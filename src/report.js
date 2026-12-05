/* Error reports: when the app breaks, send the worker (worker/strava-worker.js, POST /errors) what broke and where, so a
   broken build shows up before a gym session. Loaded first, so it also catches errors while the other scripts start.

   A report holds only: the error message (quoted text in it blanked, since that can be your data), the file and line in
   the app's own code, the build date, and the browser family. No workout data, no account, nothing from the page.
   Nothing is sent from a local copy (localhost, 127.0.0.1, a file), and at most a few reports go per visit. */
const IL_WORKER = "https://iron-ledger-strava.vpastro86.workers.dev";   // public; Strava and script keys use it too
const Report = (() => {
  const MAX = 5, sent = new Set();
  const local = () => !/^https:$/.test(location.protocol) || /^(localhost|127\.0\.0\.1|\[::1\])$|\.(localhost|test)$/.test(location.hostname);
  // Quoted text can carry what the user typed or a piece of a document ("…" is not valid JSON); property names in
  // single quotes ('sets') are code and stay. Long runs of digits are blanked too.
  function scrub(msg) {
    return String(msg || "").replace(/"[^"]*"/g, '"…"').replace(/`[^`]*`/g, "`…`").replace(/\d{5,}/g, "#").replace(/\s+/g, " ").trim().slice(0, 200);
  }
  // "src/app.js:120:7" from a stack or a script URL: only the app's own files count (not extensions, not Firebase's)
  function where(text, line, col) {
    const own = location.origin + location.pathname.replace(/[^/]*$/, "");
    if (line != null) { const f = String(text || ""); return f.startsWith(own) && /\.js$|\/$|\.html$/.test(f.split("?")[0]) ? `${f.slice(own.length).split("?")[0] || "index.html"}:${line}:${col || 0}` : null; }
    for (const m of String(text || "").matchAll(/(https?:\/\/[^\s)]+?):(\d+):(\d+)/g)) { const w = where(m[1], m[2], m[3]); if (w) return w; }
    return null;
  }
  function browser(ua = navigator.userAgent) {
    const os = /iPhone|iPad|iPod/.test(ua) ? "iOS" : /Android/.test(ua) ? "Android" : /Mac OS X/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : "other";
    const b = /Edg\/(\d+)/.exec(ua) ? ["Edge", RegExp.$1] : /Firefox\/(\d+)|FxiOS\/(\d+)/.exec(ua) ? ["Firefox", RegExp.$1 || RegExp.$2]
      : /CriOS\/(\d+)|Chrome\/(\d+)/.exec(ua) ? ["Chrome", RegExp.$1 || RegExp.$2] : /Version\/(\d+).*Safari/.exec(ua) ? ["Safari", RegExp.$1] : ["other", ""];
    return `${b[0]}${b[1] ? " " + b[1] : ""} · ${os}`;
  }
  function build() { const d = new Date(document.lastModified); return isNaN(d) ? "" : d.toISOString().slice(0, 16).replace("T", " "); }
  // The report itself, or null when it isn't ours to send
  function make(msg, at) {
    if (!at || /^Script error\.?$/.test(msg || "")) return null;   // other sites' scripts (extensions): not ours, and no details anyway
    return { msg: scrub(msg) || "(no message)", at, build: build(), browser: browser() };
  }
  function send(r) {
    if (!r || local() || sent.size >= MAX) return;
    const k = r.msg + "|" + r.at; if (sent.has(k)) return; sent.add(k);
    // text/plain skips the CORS preflight; keepalive lets it finish if the page is closing
    try { fetch(IL_WORKER + "/errors", { method: "POST", body: JSON.stringify(r), headers: { "Content-Type": "text/plain" }, keepalive: true, credentials: "omit" }).catch(() => {}); } catch {}
  }
  addEventListener("error", e => { if (e.error || e.message) send(make(e.message, where(e.filename, e.lineno, e.colno) || where(e.error?.stack))); });
  addEventListener("unhandledrejection", e => { const r = e.reason; send(make(r?.message ?? String(r), where(r?.stack))); });
  return { scrub, where, browser, make, send };
})();
