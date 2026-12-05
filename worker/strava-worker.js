/* Iron Ledger ⇄ Strava, as a Cloudflare Worker. Holds the Strava client secret and each user's Strava tokens
   (KV, keyed by Firebase uid) so neither ever reaches the public app.

   Every request must carry the user's Firebase ID token (Authorization: Bearer …), verified here against
   Google's public keys. Endpoints:
     POST /strava/exchange   {code, scope} → connect: trade the OAuth code for tokens, store them
     GET  /strava/activities ?after=<unix seconds>  → the user's activities (trimmed), refreshing tokens as needed
     POST /strava/zone2      {ids, lo, hi, bout} → minutes spent between lo and hi bpm in bouts of `bout`+ minutes, per activity
     POST /strava/disconnect → revoke access at Strava and forget the tokens
     POST /connector/create  {name, refreshToken, apiKey} → a new script key that can write only connectors/<name>
     GET  /connector/list    → your script keys: id, name, created, last used
     POST /connector/revoke  {id} → delete a script key; it stops working at once

   Script keys (Connect a script in the app): a script on the user's computer sends Authorization: Connector <key> to
     POST /connector/push    {data} → writes data to connectors/<name> in that user's log
   from any origin (no browser involved). The worker keeps the user's Firebase refresh token with the key (KV, under
   ck:<sha-256 of the key>) and the key itself is never stored, so revoking a key ends that script's access without
   touching the user's sign-in. Index of a user's keys: cks:<uid>.

   Error reports (src/report.js): the app, from an allowed origin and with no sign-in, sends
     POST /errors            {msg, at, build, browser} → kept 30 days under err:<hash of msg, at and build>, with a count
   Identical reports are merged; no account, IP or log data is stored. Only the account named in ADMIN_UID can
     GET  /errors            → the reports, newest first ({admin: false} for anyone else)
     POST /errors/clear      → delete them all

   Settings (Cloudflare dashboard → the worker → Settings → Variables and Secrets / Bindings):
     STRAVA_CLIENT_ID      text
     STRAVA_CLIENT_SECRET  secret
     FIREBASE_PROJECT_ID   text, e.g. iron-ledger-3bb13
     ALLOWED_ORIGINS       text, comma-separated, e.g. https://valerio86.github.io,http://127.0.0.1:8765
     ADMIN_UID             text, optional: the Firebase user ID that may read error reports
     TOKENS                KV namespace binding */

const JWKS_URL = "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";
let jwksCache = { keys: [], until: 0, at: 0 };

export default {
  async fetch(req, env) {
    const origin = req.headers.get("Origin") || "";
    const allowed = (env.ALLOWED_ORIGINS || "").split(",").map(s => s.trim()).filter(Boolean);
    const cors = allowed.includes(origin) ? {
      "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization, Content-Type",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Max-Age": "86400", "Vary": "Origin",
    } : {};
    const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...cors } });
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    if (new URL(req.url).pathname === "/connector/push" && req.method === "POST") return connectorPush(req, env);
    if (!cors["Access-Control-Allow-Origin"]) return json({ error: "origin_not_allowed" }, 403);
    if (new URL(req.url).pathname === "/errors" && req.method === "POST") return errorReport(req, env, json);

    let uid;
    try { uid = await verifyFirebase(req.headers.get("Authorization")?.replace(/^Bearer /, ""), env.FIREBASE_PROJECT_ID); }
    catch (e) { console.warn("auth:", e.message); return json({ error: "unauthenticated" }, 401); }

    const url = new URL(req.url);
    try {
      if (url.pathname === "/strava/exchange" && req.method === "POST") {
        const { code, scope } = await req.json();   // scope: what the user ticked on Strava's consent page
        if (!/activity:read/.test(scope || "")) return json({ error: "scope_missing" }, 400);
        const t = await stravaToken(env, { grant_type: "authorization_code", code });
        await env.TOKENS.put(uid, JSON.stringify({ access_token: t.access_token, refresh_token: t.refresh_token, expires_at: t.expires_at, athlete: t.athlete?.id }));
        return json({ athlete: { id: t.athlete?.id, firstname: t.athlete?.firstname || "" } });
      }
      if (url.pathname === "/strava/activities" && req.method === "GET") {
        const tok = await freshToken(env, uid);
        if (!tok) return json({ error: "not_connected" }, 404);
        const after = Math.max(0, parseInt(url.searchParams.get("after") || "0", 10) || 0);
        const out = [];
        for (let page = 1; page <= 3; page++) {
          const r = await fetch(`https://www.strava.com/api/v3/athlete/activities?after=${after}&per_page=100&page=${page}`, { headers: { Authorization: `Bearer ${tok}` } });
          if (r.status === 401) { await env.TOKENS.delete(uid); return json({ error: "not_connected" }, 404); }
          if (r.status === 429) return json({ error: "rate_limited" }, 429);
          if (!r.ok) return json({ error: "strava_error", status: r.status }, 502);
          const list = await r.json();
          for (const a of list) out.push({ id: String(a.id), name: a.name, sport: a.sport_type || a.type, start_local: a.start_date_local,
            moving: a.moving_time, elapsed: a.elapsed_time, distance: a.distance, re: a.suffer_score ?? null,
            hr: a.has_heartrate ? Math.round(a.average_heartrate) : null, maxhr: a.has_heartrate ? Math.round(a.max_heartrate) : null });
          if (list.length < 100) break;
        }
        return json({ activities: out });
      }
      if (url.pathname === "/strava/zone2" && req.method === "POST") {
        const tok = await freshToken(env, uid);
        if (!tok) return json({ error: "not_connected" }, 404);
        const { ids = [], lo, hi, bout = 10 } = await req.json();
        if (!(lo > 0 && hi > lo)) return json({ error: "bad_zone" }, 400);
        const zone2 = {};
        for (const id of ids.slice(0, ZONE2_MAX).filter(id => /^\d+$/.test(id))) {   // a few at a time: each one is a Strava API call
          const r = await fetch(`https://www.strava.com/api/v3/activities/${id}/streams?keys=time,heartrate&key_by_type=true`, { headers: { Authorization: `Bearer ${tok}` } });
          if (r.status === 429) break;
          if (r.status === 404) { zone2[id] = 0; continue; }
          if (!r.ok) return json({ error: "strava_error", status: r.status }, 502);
          const st = await r.json();
          zone2[id] = zoneMinutes(st.time?.data || [], st.heartrate?.data || [], lo, hi, bout);
        }
        return json({ zone2 });
      }
      if (url.pathname === "/strava/disconnect" && req.method === "POST") {
        const tok = await freshToken(env, uid).catch(() => null);
        if (tok) await fetch("https://www.strava.com/oauth/deauthorize", { method: "POST", headers: { Authorization: `Bearer ${tok}` } }).catch(() => {});
        await env.TOKENS.delete(uid);
        return json({ ok: true });
      }
      if (url.pathname === "/errors" && req.method === "GET") {
        if (!env.ADMIN_UID || uid !== env.ADMIN_UID) return json({ admin: false });
        const keys = (await env.TOKENS.list({ prefix: "err:" })).keys;
        const errors = keys.map(k => ({ id: k.name.slice(4), ...k.metadata })).filter(e => e.msg).sort((a, b) => (b.last || "").localeCompare(a.last || ""));
        return json({ admin: true, errors });
      }
      if (url.pathname === "/errors/clear" && req.method === "POST") {
        if (!env.ADMIN_UID || uid !== env.ADMIN_UID) return json({ error: "forbidden" }, 403);
        for (const k of (await env.TOKENS.list({ prefix: "err:" })).keys) await env.TOKENS.delete(k.name);
        return json({ ok: true });
      }
      if (url.pathname === "/connector/create" && req.method === "POST") {
        const { name, refreshToken, apiKey } = await req.json();
        if (!CONNECTOR_NAME.test(name || "") || name === "strava") return json({ error: "bad_name" }, 400);
        if (typeof refreshToken !== "string" || typeof apiKey !== "string") return json({ error: "bad_request" }, 400);
        const t = await idTokenFor(refreshToken, apiKey);   // the token must be this user's
        if (!t || t.uid !== uid) return json({ error: "bad_token" }, 400);
        const list = await keyIndex(env, uid);
        if (list.length >= CONNECTOR_MAX) return json({ error: "too_many_keys" }, 400);
        const key = "ilc_" + b64urlEnc(crypto.getRandomValues(new Uint8Array(32))), h = await sha256(key), created = new Date().toISOString();
        await env.TOKENS.put("ck:" + h, JSON.stringify({ uid, name, rt: refreshToken, apiKey, created }));
        await env.TOKENS.put("cks:" + uid, JSON.stringify([...list, { h, name, created }]));
        return json({ key, id: h.slice(0, 16), name });
      }
      if (url.pathname === "/connector/list" && req.method === "GET") {
        const keys = [];
        for (const k of await keyIndex(env, uid)) { const rec = JSON.parse(await env.TOKENS.get("ck:" + k.h) || "null"); if (rec) keys.push({ id: k.h.slice(0, 16), name: k.name, created: k.created, last: rec.last || null }); }
        return json({ keys });
      }
      if (url.pathname === "/connector/revoke" && req.method === "POST") {
        const { id } = await req.json(), list = await keyIndex(env, uid), k = list.find(x => x.h.slice(0, 16) === id);
        if (!k) return json({ error: "not_found" }, 404);
        await env.TOKENS.delete("ck:" + k.h);
        await env.TOKENS.put("cks:" + uid, JSON.stringify(list.filter(x => x !== k)));
        return json({ ok: true });
      }
      return json({ error: "not_found" }, 404);
    } catch (e) {
      console.error(url.pathname, e.message);   // details stay in the worker's logs, not in the browser
      return json({ error: "server_error" }, 500);
    }
  },
};

/* ---------- Error reports ---------- */
const ERR_TTL = 30 * 86400, ERR_MAX_BODY = 2000, ERR_PER_MIN = 30;
let errWindow = { start: 0, n: 0 };
const clip = (v, n) => typeof v === "string" ? v.slice(0, n) : "";
// Store one report. Each distinct error is one KV entry whose metadata holds the whole record, so GET /errors needs a
// single list call. Repeats within a minute aren't written again (KV allows one write a second per key, and the free
// plan 1,000 writes a day), so the count is "at least". Per isolate, at most ERR_PER_MIN writes a minute.
async function errorReport(req, env, json) {
  try {
    const text = await req.text();
    if (text.length > ERR_MAX_BODY) return json({ error: "too_large" }, 413);
    const b = JSON.parse(text || "null");
    const r = { msg: clip(b?.msg, 200), at: clip(b?.at, 80), build: clip(b?.build, 20), browser: clip(b?.browser, 40) };
    if (!r.msg || !/^[\w./-]+:\d+:\d+$/.test(r.at)) return json({ error: "bad_request" }, 400);
    const now = Date.now();
    if (now - errWindow.start > 60e3) errWindow = { start: now, n: 0 };
    if (++errWindow.n > ERR_PER_MIN) return json({ ok: true, kept: false });
    const key = "err:" + (await sha256(`${r.msg}|${r.at}|${r.build}`)).slice(0, 24);
    const old = (await env.TOKENS.getWithMetadata(key)).metadata;
    if (old && now - Date.parse(old.last) < 60e3) return json({ ok: true, kept: false });
    const browsers = [...new Set([r.browser, ...(old?.browsers || [])].filter(Boolean))].slice(0, 4);
    const rec = { msg: r.msg, at: r.at, build: r.build, browsers, n: (old?.n || 0) + 1, first: old?.first || new Date(now).toISOString(), last: new Date(now).toISOString() };
    // KV metadata is capped at 1 KB (as JSON, in bytes): a message in a non-Latin script can pass that at 200 characters
    while (new TextEncoder().encode(JSON.stringify(rec)).length > 1000 && rec.msg.length > 20) rec.msg = rec.msg.slice(0, -20) + "…";
    await env.TOKENS.put(key, "1", { expirationTtl: ERR_TTL, metadata: rec });
    return json({ ok: true, kept: true });
  } catch (e) {
    console.error("/errors", e.message);
    return json({ error: "bad_request" }, 400);
  }
}

/* ---------- Script keys ---------- */
const CONNECTOR_NAME = /^[a-z0-9-]{1,24}$/, CONNECTOR_MAX = 10, DOC_MAX = 200000;
async function keyIndex(env, uid) { return JSON.parse(await env.TOKENS.get("cks:" + uid) || "[]"); }
async function sha256(s) { return [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))].map(b => b.toString(16).padStart(2, "0")).join(""); }
function b64urlEnc(bytes) { return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); }
// Trade a Firebase refresh token for a 1-hour ID token: { token, uid }, or null when the token is no longer valid
async function idTokenFor(refreshToken, apiKey) {
  const r = await fetch(`https://securetoken.googleapis.com/v1/token?key=${encodeURIComponent(apiKey)}`, { method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: refreshToken }) });
  if (r.status === 400 || r.status === 401 || r.status === 403) return null;
  if (!r.ok) throw new Error(`securetoken ${r.status}`);
  const j = await r.json(); return { token: j.id_token, uid: j.user_id };
}
// A script's write. Plain JSON responses with no CORS: browsers can't call this, scripts don't need to.
async function connectorPush(req, env) {
  const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  try {
    const key = /^Connector (ilc_[A-Za-z0-9_-]{40,})$/.exec(req.headers.get("Authorization") || "")?.[1];
    if (!key) return json({ error: "unauthenticated" }, 401);
    const h = await sha256(key), rec = JSON.parse(await env.TOKENS.get("ck:" + h) || "null");
    if (!rec) return json({ error: "unauthenticated" }, 401);   // unknown or revoked
    const body = await req.json().catch(() => null), d = body && JSON.stringify(body.data);
    if (body?.check === true) {   // --check: is the key alive? Nothing is written
      const t = await idTokenFor(rec.rt, rec.apiKey);
      return t && t.uid === rec.uid ? json({ ok: true, path: "connectors/" + rec.name }) : json({ error: "key_expired" }, 401);
    }
    if (!d || body.data === null || typeof body.data !== "object") return json({ error: "bad_request" }, 400);
    if (d.length > DOC_MAX) return json({ error: "too_large" }, 413);
    const t = await idTokenFor(rec.rt, rec.apiKey);
    if (!t || t.uid !== rec.uid) {   // signed-in session gone (account deleted or disabled): the key can never work again
      await env.TOKENS.delete("ck:" + h);
      await env.TOKENS.put("cks:" + rec.uid, JSON.stringify((await keyIndex(env, rec.uid)).filter(x => x.h !== h)));
      return json({ error: "key_expired" }, 401);
    }
    const project = env.FIREBASE_PROJECT_ID, path = "connectors/" + rec.name;
    const name = `projects/${project}/databases/(default)/documents/users/${rec.uid}/docs/${encodeURIComponent(path)}`;
    const r = await fetch(`https://firestore.googleapis.com/v1/projects/${project}/databases/(default)/documents:commit`, { method: "POST",
      headers: { Authorization: `Bearer ${t.token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ writes: [{ update: { name, fields: { p: { stringValue: path }, d: { stringValue: d }, at: { integerValue: String(Date.now()) }, del: { booleanValue: false } } },
        updateTransforms: [{ fieldPath: "sat", setToServerValue: "REQUEST_TIME" }] }] }) });
    if (!r.ok) { console.error("push firestore", r.status, (await r.text()).slice(0, 200)); return json({ error: "write_failed" }, 502); }
    const now = new Date().toISOString();
    if (!rec.last || Date.parse(now) - Date.parse(rec.last) > 36e5) await env.TOKENS.put("ck:" + h, JSON.stringify({ ...rec, last: now }));   // "last used", to the hour
    return json({ ok: true, path });
  } catch (e) {
    console.error("/connector/push", e.message);
    return json({ error: "server_error" }, 500);
  }
}

const ZONE2_MAX = 10;
// Minutes in [lo, hi] bpm, counting only bouts with at least `bout` minutes in zone. A dip out of zone of up to a minute
// (a red light, a downhill) doesn't end the bout but isn't counted; gaps between samples are capped at 30 s (paused watch).
function zoneMinutes(time, hr, lo, hi, bout) {
  let total = 0, inBout = 0, out = 0;
  const close = () => { if (inBout >= bout * 60) total += inBout; inBout = 0; };
  for (let i = 1; i < Math.min(time.length, hr.length); i++) {
    const dt = Math.min(30, time[i] - time[i - 1]);
    if (hr[i] >= lo && hr[i] <= hi) { inBout += dt; out = 0; }
    else if ((out += dt) > 60) close();
  }
  close();
  return Math.round(total / 60);
}

async function stravaToken(env, params) {
  const r = await fetch("https://www.strava.com/oauth/token", { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ client_id: env.STRAVA_CLIENT_ID, client_secret: env.STRAVA_CLIENT_SECRET, ...params }) });
  const t = await r.json();
  if (!r.ok) throw new Error(`strava token ${r.status}: ${t.message || ""}`);
  return t;
}

// Access token for this user, refreshed when it has under 5 minutes left. null when not connected.
async function freshToken(env, uid) {
  const raw = await env.TOKENS.get(uid); if (!raw) return null;
  const s = JSON.parse(raw);
  if (s.expires_at - 300 > Date.now() / 1000) return s.access_token;
  const t = await stravaToken(env, { grant_type: "refresh_token", refresh_token: s.refresh_token });
  await env.TOKENS.put(uid, JSON.stringify({ ...s, access_token: t.access_token, refresh_token: t.refresh_token, expires_at: t.expires_at }));
  return t.access_token;
}

// Verify a Firebase Auth ID token (RS256 JWT) and return the uid
async function verifyFirebase(token, project) {
  if (!token) throw new Error("no token");
  const [h, p, sig] = token.split(".");
  const dec = s => JSON.parse(new TextDecoder().decode(b64url(s)));
  const header = dec(h), claims = dec(p), now = Date.now() / 1000;
  if (header.alg !== "RS256") throw new Error("alg");
  if (claims.aud !== project || claims.iss !== `https://securetoken.google.com/${project}`) throw new Error("audience");
  if (!(claims.exp > now) || !(claims.iat < now + 60) || !claims.sub) throw new Error("expired");
  // Google's signing keys: cached for as long as Google says, refetched early if a token names a key we don't have (rotation).
  // A failed fetch is never cached, so one bad response can't lock everyone out until the cache expires
  let jwk = jwksCache.until > Date.now() && jwksCache.keys.find(k => k.kid === header.kid);
  if (!jwk && !(jwksCache.until > Date.now() && Date.now() - jwksCache.at < 60e3)) {   // unknown key in a fresh cache: at most one refetch a minute
    const r = await fetch(JWKS_URL), body = r.ok ? await r.json().catch(() => null) : null;
    if (!Array.isArray(body?.keys)) throw new Error(`keys fetch ${r.status}`);
    const maxAge = +(/max-age=(\d+)/.exec(r.headers.get("Cache-Control") || "")?.[1] || 3600);
    jwksCache = { keys: body.keys, until: Date.now() + maxAge * 1000, at: Date.now() };
    jwk = body.keys.find(k => k.kid === header.kid);
  }
  if (!jwk) throw new Error("unknown key");
  const key = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  const ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, b64url(sig), new TextEncoder().encode(`${h}.${p}`));
  if (!ok) throw new Error("signature");
  return claims.sub;
}
function b64url(s) {
  const b = atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4));
  return Uint8Array.from(b, c => c.charCodeAt(0));
}
