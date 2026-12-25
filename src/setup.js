"use strict";
/* First-run setup, starter routines, and manual cardio / weigh-ins (what Strava and Garmin supplied in the artifact).
   Loaded after app.js. The last line here starts the app: boot() needs functions from both files, and starting it from
   app.js raced this file's download ("applyConnectors is not defined", stuck on "Loading your log…"). */

/* ============================== Manual log: body/<day> { weightLb?, cardio: [{ id, sport, mins, effort, re? }], tape? } ==============================
   re: imported Strava relative effort. tape: { waist, neck, arm, chest, thigh, hips? } in inches, any of them blank.
   tests: { calfL, calfR (reps), flex, ext, sideL, sideR (seconds) }, any of them blank (TESTS in app.js). */
const CARDIO_TYPES = { Run: "Run", Ride: "Bike", Rowing: "Row", Swim: "Swim", Hike: "Hike", Elliptical: "Elliptical", StairStepper: "Stairs", NordicSki: "Ski", Walk: "Walk" };
const LOW_IMPACT = ["Ride", "Rowing", "Swim", "Elliptical"];
// Relative-effort points per minute, roughly what Strava gives for each effort (30 min easy ≈ 25)
const CARDIO_EFFORT = { easy: { label: "Easy", re: .85 }, moderate: { label: "Moderate", re: 1.4 }, hard: { label: "Hard", re: 2.2 } };

S.body = {}; S.extCardio = []; S.extHealth = {}; S.tape = {}; S.tests = {};
// S.cardio / S.health are what the coach reads: connector data plus what you logged by hand
function rebuildDerived() {
  const manual = [];
  const health = structuredClone(S.extHealth), tape = {}, tests = {};
  for (const [day, b] of Object.entries(S.body)) {
    if (b.tape && Object.keys(b.tape).length) tape[day] = b.tape;
    if (b.tests && Object.keys(b.tests).length) tests[day] = b.tests;
    if (b.weightLb) health[day] = { ...(health[day] || {}), weightLb: b.weightLb };
    (b.cardio || []).forEach((c, i) => manual.push({ id: c.id, name: CARDIO_TYPES[c.sport] || c.sport, sport: c.sport, day,
      t: parseDay(day).getTime() + (6 + i) * 36e5, mins: c.mins, km: 0, re: c.re ?? Math.round(c.mins * (CARDIO_EFFORT[c.effort]?.re || 1)), muscles: CARDIO[c.sport] || {}, manual: true }));
  }
  // Strava-imported manual entries ("strava-<id>") give way once the live Strava feed has the same activity
  const live = new Set(S.extCardio.map(a => "strava-" + a.id));
  S.cardio = [...S.extCardio, ...manual.filter(a => !live.has(a.id))];
  S.health = health; S.tape = tape; S.tests = tests;
}
function bodyDoc(day) { return S.body[day] || { cardio: [] }; }
async function saveBody(day, b) {
  if (b.tape && !Object.keys(b.tape).length) { b = { ...b }; delete b.tape; }
  if (b.tests && !Object.keys(b.tests).length) { b = { ...b }; delete b.tests; }
  const empty = !b.weightLb && !(b.cardio || []).length && !b.tape && !b.tests;
  if (empty) delete S.body[day]; else S.body[day] = b;
  rebuildDerived(); render();
  await saveDoc("body/" + day, empty ? null : b);
}

// The cardio you do, in your words: "run or bike"
function cardioTypes() { const t = S.settings.cardioTypes; return t?.length ? t : ["Rowing", "Run"]; }
function cardioWords(list = cardioTypes(), n = 2) { const w = list.slice(0, n).map(t => (CARDIO_TYPES[t] || t).toLowerCase()); return w.length > 1 ? `${w.slice(0, -1).join(", ")} or ${w[w.length - 1]}` : w[0] || "cardio"; }
function lowImpactWords() { const l = cardioTypes().filter(t => LOW_IMPACT.includes(t)); return l.length ? cardioWords(l) : "bike or swim"; }

function openCardio() {
  const day = S.day, b = bodyDoc(day), d = S.clDraft || (S.clDraft = { sport: cardioTypes()[0], mins: 30, effort: "easy" });
  const types = [...new Set([...cardioTypes(), ...Object.keys(CARDIO_TYPES)])];
  $("#sheet").innerHTML = `<div class="sheet-bg" data-act="closesheet"><div class="sheet" role="dialog" aria-label="Log cardio">
    <div class="sh"><div style="display:flex;justify-content:space-between;align-items:center"><h2>Cardio · ${day === dayKey(new Date()) ? "today" : fmtDay(day)}</h2><button class="x iconbtn" data-act="closesheet" aria-label="Close">×</button></div></div>
    <div class="sb" style="display:grid;gap:14px;padding-top:12px">
      ${(b.cardio || []).length ? `<div class="list">${b.cardio.map(c => `<div class="row"><div class="l"><b>${esc(CARDIO_TYPES[c.sport] || c.sport)}</b> <span class="small muted">${c.mins} min · ${CARDIO_EFFORT[c.effort]?.label || ""}</span></div><button class="linkbtn" data-act="cl-del" data-id="${esc(c.id)}" style="color:var(--bad)">Remove</button></div>`).join("")}</div>` : ""}
      <div class="label">What</div>
      <div class="suggest">${types.map(t => `<button class="chipbtn ${d.sport === t ? "primary" : ""}" data-act="cl-sport" data-v="${t}">${CARDIO_TYPES[t] || t}</button>`).join("")}</div>
      <div class="eqmax"><span>Minutes</span><span class="stepper" style="display:inline-flex;width:auto"><button data-act="cl-mins" data-d="-5" aria-label="Fewer minutes">−</button><span class="num" style="min-width:40px;text-align:center">${d.mins}</span><button data-act="cl-mins" data-d="5" aria-label="More minutes">+</button></span></div>
      <div class="label">How hard</div>
      <div class="effort" style="justify-self:start">${Object.entries(CARDIO_EFFORT).map(([k, e]) => `<button data-act="cl-effort" data-v="${k}" aria-pressed="${d.effort === k}">${e.label}</button>`).join("")}</div>
      <p class="small muted" style="margin:0">Easy: you could hold a conversation. Hard: intervals or racing.</p>
      <button class="btn primary" data-act="cl-save">Save cardio</button>
    </div></div></div>`;
}
function openWeight() {
  const day = S.day, b = bodyDoc(day), lw = latestWeight(day);
  $("#sheet").innerHTML = `<div class="sheet-bg" data-act="closesheet"><div class="sheet" role="dialog" aria-label="Weigh-in">
    <div class="sh"><div style="display:flex;justify-content:space-between;align-items:center"><h2>Weigh-in · ${day === dayKey(new Date()) ? "today" : fmtDay(day)}</h2><button class="x iconbtn" data-act="closesheet" aria-label="Close">×</button></div></div>
    <div class="sb" style="display:grid;gap:12px;padding-top:12px">
      <label class="eqmax" for="wt-in"><span>Bodyweight</span><span class="stepper" style="display:inline-flex;width:auto"><input id="wt-in" inputmode="decimal" value="${b.weightLb ? toDisp(b.weightLb) : ""}" placeholder="${lw ? toDisp(lw.weightLb) : ""}" style="width:80px"><span class="u">${unit()}</span></span></label>
      <p class="small muted" style="margin:0">Weigh in the morning, after the bathroom, before eating. A few times a week is enough: the coach follows the trend, not single days.</p>
      <div class="actions" style="margin-top:0"><button class="btn primary" data-act="wt-save">Save</button>${b.weightLb ? `<button class="btn ghost" data-act="wt-del">Remove</button>` : ""}</div>
    </div></div></div>`;
  setTimeout(() => $("#wt-in")?.focus(), 50);
}

// Tape measurements: every 2 weeks or so, entered in inches or cm (stored in inches)
function openTape() {
  const day = S.day, b = bodyDoc(day), cur = b.tape || {}, last = lastTape(addDays(day, -1)), h = S.settings.heightIn;
  const rows = tapeFields().map(([k, n, how]) => `<label class="eqmax" for="tp-${k}" style="align-items:flex-start"><span><b>${n}</b><span class="small muted" style="display:block">${how}</span></span>
      <span class="stepper" style="display:inline-flex;width:auto;flex:none"><input id="tp-${k}" inputmode="decimal" value="${cur[k] ? toTape(cur[k]) : ""}" placeholder="${last?.[k] ? toTape(last[k]) : ""}" style="width:70px"><span class="u">${tapeUnit()}</span></span></label>`).join("");
  $("#sheet").innerHTML = `<div class="sheet-bg" data-act="closesheet"><div class="sheet" role="dialog" aria-label="Measurements">
    <div class="sh"><div style="display:flex;justify-content:space-between;align-items:center"><h2>Measurements · ${day === dayKey(new Date()) ? "today" : fmtDay(day)}</h2><button class="x iconbtn" data-act="closesheet" aria-label="Close">×</button></div></div>
    <div class="sb" style="display:grid;gap:12px;padding-top:12px">
      <p class="small muted" style="margin:0">In the morning before eating, tape snug but not pressing in, same side each time. Leave any blank. Every 2 weeks is enough: smaller changes than that are within measuring error.${last ? ` Grey numbers are from ${fmtDay(last.day, { month: "short", day: "numeric" })}.` : ""}</p>
      ${rows}
      ${!h || !S.settings.stdSex ? `<p class="small muted" style="margin:0">For a body-fat estimate from waist and neck, add your ${[!h && "height", !S.settings.stdSex && "men's or women's standards"].filter(Boolean).join(" and ")} under Setup → About you.</p>` : ""}
      <div class="actions" style="margin-top:0"><button class="btn primary" data-act="tape-save">Save</button>${b.tape ? `<button class="btn ghost" data-act="tape-del">Remove</button>` : ""}</div>
    </div></div></div>`;
  setTimeout(() => $("#tp-waist")?.focus(), 50);
}

// Tests: the calf raise test and McGill's four core holds. Any can be left blank; the last result of each counts.
function openTests() {
  const day = S.day, b = bodyDoc(day), cur = b.tests || {}, prev = lastTests(addDays(day, -1));
  const field = k => { const T = TESTS[k];
    return `<label class="eqmax" for="ts-${k}" style="align-items:flex-start"><span><b>${T.n}</b>${T.how ? `<span class="small muted" style="display:block">${T.how}</span>` : ""}</span>
      <span class="stepper" style="display:inline-flex;width:auto;flex:none"><input id="ts-${k}" inputmode="numeric" value="${cur[k] ?? ""}" placeholder="${prev[k]?.v ?? ""}" style="width:64px"><span class="u">${T.u}</span></span></label>`; };
  const group = (title, how, keys) => `<div class="label">${title}</div><p class="small muted" style="margin:0">${how}</p>${keys.map(field).join("")}`;
  $("#sheet").innerHTML = `<div class="sheet-bg" data-act="closesheet"><div class="sheet" role="dialog" aria-label="Tests">
    <div class="sh"><div style="display:flex;justify-content:space-between;align-items:center"><h2>Tests · ${day === dayKey(new Date()) ? "today" : fmtDay(day)}</h2><button class="x iconbtn" data-act="closesheet" aria-label="Close">×</button></div></div>
    <div class="sb" style="display:grid;gap:12px;padding-top:12px">
      <p class="small muted" style="margin:0">Fill in whichever you did; leave the rest blank. Test when fresh, not after a workout, and every couple of months at most.${Object.keys(prev).length ? " Grey numbers are your last results." : ""}</p>
      ${group("Calf raise test", TEST_HOW.calf, ["calfL", "calfR"])}
      ${group("Core endurance (McGill)", TEST_HOW.core, ["flex", "ext", "sideL", "sideR"])}
      <div class="actions" style="margin-top:0"><button class="btn primary" data-act="tests-save">Save</button>${b.tests ? `<button class="btn ghost" data-act="tests-del">Remove</button>` : ""}</div>
    </div></div></div>`;
}

/* ============================== Starter routines ============================== */
// Each slot lists exercises best-first; the first one your equipment allows is used.
const SLOTS = {
  squat: ["squat", "front_squat", "goblet", "split_squat"],
  single: ["split_squat", "lunge", "step_up"],
  hinge: ["rdl", "deadlift", "hip_thrust", "sl_rdl", "glute_bridge"],
  hpush: ["bench", "db_bench", "floor_press", "pushup"],
  vpush: ["ohp", "db_ohp", "pike_pushup"],
  incline: ["incline_db", "pushup"],
  hpull: ["db_row", "bb_row", "inv_row", "rev_fly"],
  vpull: ["pullup", "chinup", "pulldown"],
  rear: ["face_pull", "rev_fly"],
  biceps: ["db_curl", "bb_curl", "hammer"],
  triceps: ["tri_oh", "skull", "pushdown", "dip"],
  side: ["lateral"],
  calves: ["calf", "bk_calf"],
  core: ["plank", "leg_raise", "ab_wheel", "crunch"],
};
const TEMPLATES = {
  full2: { n: "Full body A/B", days: 2, routines: [["Full body A", ["squat", "hpush", "hpull", "side", "core"]], ["Full body B", ["hinge", "vpush", "vpull", "biceps", "triceps"]]] },
  full3: { n: "Full body A/B/C", days: 3, routines: [["Full body A", ["squat", "hpush", "hpull", "core"]], ["Full body B", ["hinge", "vpush", "vpull", "biceps"]], ["Full body C", ["single", "incline", "hpull", "rear", "triceps"]]] },
  ul4: { n: "Upper / lower", days: 4, routines: [["Upper A", ["hpush", "hpull", "vpush", "vpull", "biceps"]], ["Lower A", ["squat", "hinge", "calves", "core"]], ["Upper B", ["vpush", "vpull", "incline", "hpull", "triceps"]], ["Lower B", ["hinge", "single", "calves", "core"]]] },
};
function slotPick(slot, used) { return SLOTS[slot].find(id => canDo(id) && !used.has(id)); }
function buildRoutines(tplKey) {
  const out = {};
  TEMPLATES[tplKey].routines.forEach(([name, slots], i) => {
    const used = new Set(), items = [];
    for (const s of slots) {
      const id = slotPick(s, used); if (!id) continue;
      used.add(id);
      const k = exById(id).kind, main = ["squat", "hinge", "hpush", "vpush", "hpull", "vpull", "single"].includes(s);
      items.push({ ex: id, sets: 3, r: k === "time" ? 30 : main ? 6 : 10, rHi: k === "time" ? 45 : main ? 10 : 15, w: 0 });
    }
    if (items.length) out[`${tplKey}-${i + 1}`] = { name, items };
  });
  return out;
}

/* ============================== First-run setup ============================== */
const EQUIP_PRESETS = {
  none: { n: "Nothing yet", have: [] },
  home: { n: "Home basics", have: ["dumbbells", "bench", "pullupBar", "bands"] },
  gym: { n: "A full gym", have: Object.keys(EQUIP) },
};
function needsSetup() { return S.mode === "live" && !S.settings.setup && !Object.keys(S.sessions).length && !Object.keys(S.routines).length; }
function obDraft() {
  return S.ob || (S.ob = { unit: S.settings.unit || "lb", bw: "", goal: "maintain", have: [], lifts: 3, tpl: "full3", cardio: ["Run"], cardioN: 2, cardioMin: 60 });
}
function renderSetup() {
  const d = obDraft(), u = d.unit;
  const tpls = Object.entries(TEMPLATES);
  const q = (n, title, hint, body) => `<section class="block" style="margin-block:14px 22px"><div class="label">${n}</div><h2>${title}</h2>${hint ? `<p class="small muted" style="margin:0">${hint}</p>` : ""}${body}</section>`;
  const chip = (act, v, on, label) => `<button type="button" class="chipbtn ${on ? "primary" : ""}" data-act="${act}" data-v="${v}" aria-pressed="${on}">${label}</button>`;
  const preview = d.tpl !== "own" ? (() => {
    const saved = S.settings; S.settings = { ...S.settings, equip: { have: d.have, max: {} } };
    const rs = buildRoutines(d.tpl); S.settings = saved;
    return `<div class="list">${Object.values(rs).map(r => `<div class="row"><div class="l"><b>${esc(r.name)}</b><div class="small muted">${r.items.map(it => esc(exById(it.ex).name)).join(" · ")}</div></div></div>`).join("")}</div>`;
  })() : `<p class="small muted" style="margin:0">Log a session on the Today tab, or make a routine under Setup → Sessions.</p>`;
  return `
    <header class="top"><div class="brand"><img class="mark" src="icons/icon.svg" alt="" width="30" height="30"><h1>Iron Ledger</h1></div></header>
    <p style="margin:4px 0 0;max-width:52ch">A lifting log with a coach that watches your weekly volume, recovery and joints, and picks what to do each day. A few questions to set it up. You can change all of it later under Setup (the gear at the top).</p>
    ${q("1 of 6", "Units", "", `<div class="suggest">${chip("ob-unit", "lb", u === "lb", "Pounds (lb)")}${chip("ob-unit", "kg", u === "kg", "Kilograms (kg)")}</div>`)}
    ${q("2 of 6", "Bodyweight", "Used for bodyweight exercises and calorie targets. Log weigh-ins later from the Today tab.",
      `<label class="eqmax" for="ob-bw"><span>Today</span><span class="stepper" style="display:inline-flex;width:auto"><input id="ob-bw" inputmode="decimal" value="${esc(d.bw)}" placeholder="${u === "kg" ? "70" : "155"}" style="width:80px"><span class="u">${u}</span></span></label>`)}
    ${q("3 of 6", "Goal", "The coach steers your eating toward this weight trend. No food logging.",
      `<div class="suggest">${chip("ob-goal", "cut", d.goal === "cut", "Lose fat")}${chip("ob-goal", "maintain", d.goal === "maintain", "Get stronger, same weight")}${chip("ob-goal", "bulk", d.goal === "bulk", "Build muscle (lean bulk)")}</div>`)}
    ${q("4 of 6", "Equipment", "What you can train with. Exercises that need gear you don't have are swapped out.",
      `<div class="suggest">${Object.entries(EQUIP_PRESETS).map(([k, p]) => `<button type="button" class="chipbtn" data-act="ob-preset" data-v="${k}">${p.n}</button>`).join("")}</div>
       <div class="mgrid">${Object.entries(EQUIP).map(([k, n]) => `<button type="button" data-act="ob-eq" data-v="${k}" data-w="${d.have.includes(k) ? 1 : 0}" aria-pressed="${d.have.includes(k)}">${n}</button>`).join("")}</div>`)}
    ${q("5 of 6", "Lifting", "How many days a week you'll lift, and a starter plan. Starter weights are blank: pick something you can do for the low end of the reps with good form.",
      `<div class="suggest">${[2, 3, 4].map(n => chip("ob-lifts", n, d.lifts === n, `${n} days`)).join("")}</div>
       <div class="suggest">${tpls.map(([k, t]) => chip("ob-tpl", k, d.tpl === k, t.n)).join("")}${chip("ob-tpl", "own", d.tpl === "own", "I'll build my own")}</div>
       ${preview}`)}
    ${q("6 of 6", "Cardio", "What you do, and how much a week. Log it from the Today tab; it counts toward fatigue and joint load.",
      `<div class="suggest">${Object.entries(CARDIO_TYPES).filter(([k]) => k !== "Walk").map(([k, n]) => chip("ob-cardio", k, d.cardio.includes(k), n)).join("")}</div>
       <div class="list">
         <div class="row"><div class="l"><b>Sessions a week</b></div><span class="stepper" style="display:inline-flex;width:auto"><button data-act="ob-cn" data-d="-1" aria-label="Fewer">−</button><span class="num" style="min-width:24px;text-align:center">${d.cardioN}</span><button data-act="ob-cn" data-d="1" aria-label="More">+</button></span></div>
         <div class="row"><div class="l"><b>Minutes a week</b></div><span class="stepper" style="display:inline-flex;width:auto"><button data-act="ob-cm" data-d="-10" aria-label="Fewer">−</button><span class="num" style="min-width:36px;text-align:center">${d.cardioMin}</span><button data-act="ob-cm" data-d="10" aria-label="More">+</button></span></div>
       </div>`)}
    <div class="actions"><button class="btn primary" data-act="ob-done">Start training</button>${window.Sync?.state.configured ? `<button class="btn ghost" data-act="ac-open">I have an account</button>` : ""}<button class="btn ghost" data-act="import">Restore a backup instead</button></div>
    <p class="small muted">Everything stays on this device unless you sign in to sync. Not medical advice: stop if something hurts, and check with a doctor if you have an injury or condition. <a href="privacy.html" style="color:var(--accent)">Privacy</a></p>`;
}
async function finishSetup() {
  const d = obDraft(), today = dayKey(new Date());
  const bwRaw = parseFloat(d.bw), bwLbV = isFinite(bwRaw) && bwRaw > 0 ? +(d.unit === "kg" ? bwRaw * LB_PER_KG : bwRaw).toFixed(1) : null;
  if (!bwLbV) { toast("Add your bodyweight first"); $("#ob-bw")?.focus(); return; }
  S.settings = { ...S.settings, unit: d.unit, setup: { done: today, tpl: d.tpl },
    equip: { have: d.have, max: {} }, cardioTypes: d.cardio,
    week: { lifts: d.lifts, cardio: d.cardio.length ? d.cardioN : 0, cardioMin: d.cardio.length ? d.cardioMin : 0 },
    nutrition: { goal: d.goal, perLb: 15.5, changes: [] } };
  const routines = d.tpl === "own" ? {} : buildRoutines(d.tpl);
  for (const [id, r] of Object.entries(routines)) { S.routines[id] = { ...r, id }; await saveDoc("routines/" + id, r); }
  await saveBody(today, { ...bodyDoc(today), weightLb: bwLbV });
  await saveDoc("settings/main", S.settings);
  S.ob = null; S.tab = "today"; render(); window.scrollTo(0, 0);
}

document.addEventListener("click", async ev => {
  const b = ev.target.closest("[data-act]"); if (!b) return;
  const act = b.dataset.act, v = b.dataset.v;
  if (act.startsWith("ob-")) {
    const d = obDraft(), bwEl = $("#ob-bw"); if (bwEl) d.bw = bwEl.value;
    switch (act) {
      case "ob-unit": if (d.unit !== v && parseFloat(d.bw)) d.bw = String(Math.round(v === "kg" ? d.bw / LB_PER_KG : d.bw * LB_PER_KG)); d.unit = v; break;
      case "ob-goal": d.goal = v; break;
      case "ob-preset": d.have = [...EQUIP_PRESETS[v].have]; break;
      case "ob-eq": d.have = d.have.includes(v) ? d.have.filter(x => x !== v) : [...d.have, v]; break;
      case "ob-lifts": d.lifts = +v; d.tpl = { 2: "full2", 3: "full3", 4: "ul4" }[v]; break;
      case "ob-tpl": d.tpl = v; break;
      case "ob-cardio": d.cardio = d.cardio.includes(v) ? d.cardio.filter(x => x !== v) : [...d.cardio, v]; break;
      case "ob-cn": d.cardioN = Math.min(6, Math.max(0, d.cardioN + +b.dataset.d)); break;
      case "ob-cm": d.cardioMin = Math.min(300, Math.max(0, d.cardioMin + +b.dataset.d)); break;
      case "ob-done": return finishSetup();
    }
    const y = window.scrollY; render(); window.scrollTo(0, y); return;
  }
  const d = S.clDraft;
  switch (act) {
    case "cl-open": S.clDraft = null; openCardio(); break;
    case "cl-sport": d.sport = v; openCardio(); break;
    case "cl-mins": d.mins = Math.min(300, Math.max(5, d.mins + +b.dataset.d)); openCardio(); break;
    case "cl-effort": d.effort = v; openCardio(); break;
    case "cl-save": { const day = S.day, bd = bodyDoc(day);
      await saveBody(day, { ...bd, cardio: [...(bd.cardio || []), { id: uid(), sport: d.sport, mins: d.mins, effort: d.effort }] });
      closeSheet(); toast(`Logged ${d.mins} min ${(CARDIO_TYPES[d.sport] || d.sport).toLowerCase()}`); break; }
    case "cl-del": { const day = S.day, bd = bodyDoc(day); await saveBody(day, { ...bd, cardio: bd.cardio.filter(c => c.id !== b.dataset.id) }); openCardio(); break; }
    case "cardiotype": { const cur = cardioTypes(), next = cur.includes(v) ? cur.filter(x => x !== v) : [...cur, v];
      if (!next.length) { toast("Keep at least one, or set cardio sessions to 0"); return; }
      S.settings = { ...S.settings, cardioTypes: next }; render(); await saveDoc("settings/main", S.settings); break; }
    case "wt-open": openWeight(); break;
    case "wt-save": { const n = parseFloat($("#wt-in").value);
      if (!isFinite(n) || n <= 0) { toast("Enter a weight"); return; }
      await saveBody(S.day, { ...bodyDoc(S.day), weightLb: fromDisp(n) }); closeSheet(); toast("Weigh-in saved"); break; }
    case "wt-del": { const bd = { ...bodyDoc(S.day) }; delete bd.weightLb; await saveBody(S.day, bd); closeSheet(); break; }
    case "tape-open": openTape(); break;
    case "tape-save": { const t = {};
      for (const [k] of tapeFields()) { const raw = $("#tp-" + k)?.value.trim(); if (!raw) continue;
        const v = fromTape(raw); if (!(v >= TAPE_RANGE[k][0] && v <= TAPE_RANGE[k][1])) { toast(`Check the ${TAPE_NAMES[k].toLowerCase()} number`); $("#tp-" + k)?.focus(); return; }
        t[k] = v; }
      const old = bodyDoc(S.day).tape || {};
      if (old.hips && !t.hips && !tapeFields().some(([k]) => k === "hips")) t.hips = old.hips;   // hips aren't shown for men's standards: keep any already logged
      if (!Object.keys(t).length) { toast("Enter at least one measurement"); return; }
      await saveBody(S.day, { ...bodyDoc(S.day), tape: t }); closeSheet(); toast("Measurements saved"); break; }
    case "tests-open": openTests(); break;
    case "tests-save": { const t = {};
      for (const k of Object.keys(TESTS)) { const raw = $("#ts-" + k)?.value.trim(); if (!raw) continue;
        const v = Math.round(parseFloat(raw.replace(",", ".")));
        if (!(v >= 0 && v <= TESTS[k].max)) { toast(`Check the ${TESTS[k].n.toLowerCase()} number`); $("#ts-" + k)?.focus(); return; }
        t[k] = v; }
      if (!Object.keys(t).length) { toast("Enter at least one result"); return; }
      await saveBody(S.day, { ...bodyDoc(S.day), tests: t }); closeSheet(); toast("Test results saved"); break; }
    case "tests-del": { const bd = { ...bodyDoc(S.day) }; delete bd.tests; await saveBody(S.day, bd); closeSheet(); break; }
    case "tape-del": { const bd = { ...bodyDoc(S.day) }; delete bd.tape; await saveBody(S.day, bd); closeSheet(); break; }
  }
});

/* ============================== Account (sync.js does the work) ============================== */
const SYNC_TXT = { off: "", syncing: "Syncing…", saving: "Saving…", synced: "Synced", error: "Sync problem" };
function renderAccount() {
  const st = window.Sync?.state; if (!st?.configured) return "";
  const u = st.user;
  return `<section class="block">
    <h2>Account</h2>
    ${u ? `<div class="list"><div class="row"><div class="l"><b>${esc(u.name || u.email)}</b><div class="small muted">${esc(u.name ? u.email : "")}${st.msg ? ` · ${esc(st.msg)}` : ""}</div></div>
        <span class="pill ${st.status === "error" ? "bad" : st.status === "synced" ? "good" : "neutral"}">${SYNC_TXT[st.status] || ""}</span></div></div>
      <div class="actions" style="margin-top:0"><button class="btn" data-act="ac-out">Sign out</button><button class="btn ghost" data-act="ac-del" style="color:var(--bad)">${S.confirmDel === "account" ? "Tap again to delete everything" : "Delete account"}</button></div>
      <p class="small muted" style="margin:0">Signing out removes the log from this device. It stays in your account. Deleting the account erases it everywhere.</p>`
    : `<p class="small muted" style="margin:0">Sign in to keep your log in sync across your phone and computer, and safe if you lose a device. Without an account it stays on this device only.</p>
      <div class="actions" style="margin-top:0"><button class="btn primary" data-act="ac-open">Sign in or create account</button></div>`}
  </section>`;
}
function openAccount(mode = "in", msg = "") {
  const email = $("#ac-email")?.value || "";
  $("#sheet").innerHTML = `<div class="sheet-bg" data-act="closesheet"><div class="sheet" role="dialog" aria-label="Account">
    <div class="sh"><div style="display:flex;justify-content:space-between;align-items:center"><h2>${mode === "up" ? "Create account" : mode === "reset" ? "Reset password" : "Sign in"}</h2><button class="x iconbtn" data-act="closesheet" aria-label="Close">×</button></div></div>
    <form class="sb" id="ac-form" data-mode="${mode}" style="display:grid;gap:10px;padding-top:12px">
      ${mode !== "reset" ? `<button type="button" class="btn" data-act="ac-google">Continue with Google</button><div class="small muted" style="text-align:center">or with email</div>` : ""}
      <input class="search" id="ac-email" type="email" autocomplete="email" placeholder="Email" value="${esc(email)}" required>
      ${mode !== "reset" ? `<input class="search" id="ac-pw" type="password" autocomplete="${mode === "up" ? "new-password" : "current-password"}" placeholder="Password${mode === "up" ? " (6+ characters)" : ""}" required>` : ""}
      ${msg ? `<div class="hint ${/sent/i.test(msg) ? "info" : "bad"}">${esc(msg)}</div>` : ""}
      <button class="btn primary" type="submit">${mode === "up" ? "Create account" : mode === "reset" ? "Send reset email" : "Sign in"}</button>
      <div class="small" style="display:flex;gap:16px;flex-wrap:wrap">
        ${mode !== "in" ? `<button type="button" class="linkbtn" data-act="ac-mode" data-v="in">I have an account</button>` : `<button type="button" class="linkbtn" data-act="ac-mode" data-v="up">Create an account</button>`}
        ${mode !== "reset" ? `<button type="button" class="linkbtn" data-act="ac-mode" data-v="reset">Forgot password</button>` : ""}
      </div>
      <p class="small muted" style="margin:0">Your current log on this device is added to the account. <a href="privacy.html" style="color:var(--accent)">Privacy</a></p>
    </form></div></div>`;
}
document.addEventListener("submit", async ev => {
  if (ev.target.id !== "ac-form") return;
  ev.preventDefault();
  const mode = ev.target.dataset.mode, email = $("#ac-email").value.trim(), pw = $("#ac-pw")?.value;
  try {
    if (mode === "reset") { await Sync.reset(email); openAccount("in", "Reset email sent. Check your inbox."); return; }
    await (mode === "up" ? Sync.signUp(email, pw) : Sync.signIn(email, pw));
    closeSheet(); toast("Signed in. Syncing your log.");
  } catch (msg) { openAccount(mode, String(msg)); }
});
document.addEventListener("click", async ev => {
  const b = ev.target.closest("[data-act]"); if (!b || !b.dataset.act.startsWith("ac-")) return;
  switch (b.dataset.act) {
    case "ac-open": openAccount(); break;
    case "ac-mode": openAccount(b.dataset.v); break;
    case "ac-google": try { await Sync.google(); closeSheet(); toast("Signed in. Syncing your log."); } catch (msg) { openAccount("in", String(msg)); } break;
    case "ac-out": {
      const left = (await LocalStore.open()).pending().length;
      if (left && !confirm("Some changes haven't reached your account yet (no connection?). Sign out anyway and lose them?")) return;
      await Sync.signOut(); location.reload(); break;
    }
    case "ac-del":
      if (S.confirmDel !== "account") { S.confirmDel = "account"; render(); return; }
      try { await Sync.recentLogin(); if (S.connectors.strava) await stravaDisconnect(); await Sync.deleteAccount(); location.reload(); } catch (msg) { S.confirmDel = null; toast(String(msg)); render(); }
      break;
  }
});

/* ============================== Script connectors ============================== */
// A script on your own computer (e.g. iron-ledger-sync/garmin_pull.py) writes connectors/<name> into your account:
// { source, updated, days: { "YYYY-MM-DD": { readiness, sleepScore, hrv, weightLb, ... } } }. Same shape as the Drive file.
S.connectors = {};
function applyConnectors() {
  const sv = S.connectors.strava;
  if (sv?.activities) {
    S.extCardio = sv.activities.map(a => {
      const d = new Date(String(a.start_local).replace(/Z$/, "")), mins = Math.round((a.moving || 0) / 60);   // Strava's "local" time carries a fake Z
      return { id: a.id, name: a.name, sport: a.sport, day: dayKey(d), t: d.getTime() + (a.elapsed || 0) * 1000, mins, km: (a.distance || 0) / 1000,
        re: a.re ?? Math.round(mins * CARDIO_EFFORT.easy.re), muscles: CARDIO[a.sport] || {}, z2: a.z2 || 0 };
    });
    S.conn.strava = { st: "ok", at: Date.parse(sv.updated), n: sv.activities.length, msg: `${sv.athlete ? sv.athlete + " · " : ""}updated ${new Date(Date.parse(sv.updated)).toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" })}.` };
  } else {
    S.extCardio = [];
    S.conn.strava = { st: S.stravaErr ? "bad" : "soon", msg: S.stravaErr || (!stravaReady() ? "Coming soon." : window.Sync?.state.user ? "Runs, rides and rows add fatigue to the muscles they use." : "Sign in to connect Strava.") };
  }
  const g = S.connectors.garmin;
  if (g?.days) {
    S.extHealth = g.days; rebuildDerived();
    S.conn.garmin = { st: "ok", at: Date.parse(g.updated) || Date.now(), n: Object.keys(g.days).length, msg: `Updated ${new Date(Date.parse(g.updated)).toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" })} by your sync script.` };
  } else {
    S.extHealth = {}; rebuildDerived();
    S.conn.garmin = { st: "soon", msg: "Needs a sync script on your computer, and an account (see Connect a script)." };
  }
}
// Script keys live in the worker (worker/strava-worker.js, /connector/*): each one can write only connectors/<name>,
// and revoking it here stops it at once. The key is shown once, when it's copied; the worker keeps only its hash.
const SCRIPT_NAMES = { garmin: "Garmin" };
async function loadScriptKeys() {
  S.ckeys = S.ckeys || { list: null };
  try { S.ckeys = { list: (await stravaCall("/connector/list")).keys }; } catch (e) { S.ckeys = { list: null, err: e.code === "not_found" ? "The worker needs updating first (see the README)." : "Couldn't load your keys. Try again later." }; }
  render();
}
function renderConnectorKey() {
  if (!window.Sync?.state.user || !stravaReady()) return "";
  if (!S.ckeys) { S.ckeys = { list: null }; loadScriptKeys(); }
  const { list, err } = S.ckeys, when = t => t ? new Date(t).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "never";
  const rows = (list || []).map(k => `<div class="row"><div class="l"><b>${esc(SCRIPT_NAMES[k.name] || k.name)}</b><div class="small muted">Made ${when(k.created)} · last used ${when(k.last)}</div></div>
    <button class="linkbtn" data-act="ck-revoke" data-id="${esc(k.id)}" style="color:var(--bad)">${S.ckConfirm === k.id ? "Confirm revoke" : "Revoke"}</button></div>`).join("");
  return fold("ckeys", "Connect a script (advanced)", `<div style="display:grid;gap:8px;margin-top:8px">
      <p class="small muted" style="margin:0">For a sync script on your own computer, like the Garmin one. A key can only update that script's data, and you can revoke it here at any time; it stops working straight away.</p>
      ${err ? `<p class="small" style="margin:0;color:var(--bad)">${esc(err)}</p>` : list == null ? `<p class="small muted" style="margin:0">Loading your keys…</p>` : rows ? `<div class="list">${rows}</div>` : `<p class="small muted" style="margin:0">No script keys yet.</p>`}
      ${S.ckShow ? `<textarea class="mono" readonly rows="3" aria-label="Your new key" style="width:100%">${esc(S.ckShow)}</textarea><div class="actions" style="margin-top:0"><button class="btn primary" data-act="ck-copy">Copy key</button></div>`
        : `<div class="actions" style="margin-top:0"><button class="btn" data-act="ck-new" data-name="garmin">New key for Garmin</button></div>`}
      <p class="small muted" style="margin:0">The key is copied once. Then in Terminal on your Mac: <code class="mono">pbpaste &gt; ~/.iron-ledger-key &amp;&amp; chmod 600 ~/.iron-ledger-key</code>, and clear your clipboard.</p>
      <p class="small muted" style="margin:0">Keys copied before December 2026 were your sign-in itself and can't be revoked here. If you still have one, replace it with a new key.</p>
    </div>`);
}
document.addEventListener("click", async ev => {
  const b = ev.target.closest("[data-act^=ck-]"); if (!b) return;
  if (b.dataset.act === "ck-new") {
    try {
      const { apiKey, refreshToken } = Sync.connectorKey();
      const r = await stravaCall("/connector/create", { name: b.dataset.name, refreshToken, apiKey });
      const txt = JSON.stringify({ worker: STRAVA_CFG.worker, key: r.key });
      // Some browsers won't copy after a network wait: then show it once, with a Copy button (a fresh tap)
      try { await navigator.clipboard.writeText(txt); S.ckShow = null; toast("Key copied. Paste it into the file, then clear your clipboard."); } catch { S.ckShow = txt; }
    } catch (e) { S.ckShow = null; toast(e.code === "too_many_keys" ? "Too many keys. Revoke one first." : e.code === "not_found" ? "The worker needs updating first." : "Couldn't make a key. Try again."); }
    loadScriptKeys();
  }
  if (b.dataset.act === "ck-copy") {
    try { await navigator.clipboard.writeText(S.ckShow); S.ckShow = null; render(); toast("Key copied. Paste it into the file, then clear your clipboard."); } catch { toast("Select the key and copy it."); }
  }
  if (b.dataset.act === "ck-revoke") {
    const id = b.dataset.id;
    if (S.ckConfirm !== id) { S.ckConfirm = id; render(); return; }
    S.ckConfirm = null;
    try { await stravaCall("/connector/revoke", { id }); toast("Key revoked"); } catch { toast("Couldn't revoke it. Try again."); }
    loadScriptKeys();
  }
});

/* ---------- Error reports (src/report.js sends them to the worker). Only the account named in the worker's ADMIN_UID can
   read them; everyone else gets {admin: false} and is never asked again until the next app open. ---------- */
const ERR_EVERY = 30 * 60e3;
async function loadErrors(force = false) {
  if (!stravaReady() || !window.Sync?.state.user) { S.errs = null; return; }
  if (S.errsAdmin === false || (!force && Date.now() - (S.errsAt || 0) < ERR_EVERY)) return;
  S.errsAt = Date.now();
  try { S.errsSeen = localStorage.getItem("il-errs-seen") || ""; } catch { S.errsSeen = ""; }
  try {
    const r = await stravaCall("/errors");
    S.errsAdmin = !!r.admin; S.errs = r.admin ? r.errors : null;
  } catch { S.errsAt = 0; return; }   // offline, or a worker without /errors yet: try again next time
  render();
}
function errsNew() { return (S.errs || []).filter(e => (e.last || "") > (S.errsSeen || "")).length; }
function markErrsSeen() {
  const newest = (S.errs || []).reduce((m, e) => (e.last || "") > m ? e.last : m, S.errsSeen || "");
  if (newest === S.errsSeen) return;
  S.errsSeen = newest; try { localStorage.setItem("il-errs-seen", newest); } catch {}
}
function renderErrors() {
  const list = S.errs || [], when = t => t ? new Date(t).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "";
  const seen = S.errsSeen || "";
  markErrsSeen();   // looking at the page counts as seeing them; the banner goes on the next redraw
  const rows = list.map(e => `<div class="row"><div class="l" style="min-width:0">
      <b class="mono" style="font-size:13px;overflow-wrap:anywhere">${esc(e.msg)}</b>
      <div class="small muted">${(e.last || "") > seen ? `<span class="pill warn">New</span> ` : ""}<span class="mono">${esc(e.at)}</span> · ${e.n}× · last ${esc(when(e.last))}${e.first && e.first !== e.last ? `, first ${esc(when(e.first))}` : ""}</div>
      <div class="small muted">${esc((e.browsers || []).join(", "))}${e.build ? ` · build ${esc(e.build)}` : ""}</div></div></div>`).join("");
  return `<section class="block">
      <h2>Error reports</h2>
      <p class="small muted" style="margin:0">Crashes from every device using the app, merged and kept for 30 days. Each holds the error, where in the code, the build and the browser: no account and no log data. Only you see this page.</p>
      ${rows ? `<div class="list">${rows}</div>` : `<p class="small muted">No errors reported in the last 30 days.</p>`}
      <div class="actions" style="margin-top:0"><button class="btn" data-act="err-refresh">Refresh</button>${rows ? `<button class="btn" data-act="err-clear" style="color:var(--bad)">${S.errConfirm ? "Confirm clear all" : "Clear all"}</button>` : ""}</div>
    </section>`;
}
document.addEventListener("click", async ev => {
  const b = ev.target.closest("[data-act^=err-]"); if (!b) return;
  if (b.dataset.act === "err-open") { if (S.tab !== "settings") S.prevTab = S.tab; S.tab = "settings"; S.setupPage = "errors"; render(); window.scrollTo(0, 0); }
  if (b.dataset.act === "err-refresh") { await loadErrors(true); toast("Up to date"); }
  if (b.dataset.act === "err-clear") {
    if (!S.errConfirm) { S.errConfirm = true; render(); return; }
    S.errConfirm = false;
    try { await stravaCall("/errors/clear", {}); S.errs = []; toast("Cleared"); } catch { toast("Couldn't clear them. Try again."); }
    render();
  }
});
window.addEventListener("il-user", () => { S.errsAdmin = undefined; loadErrors(true); });
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") loadErrors(); });

/* ============================== Strava (through worker/strava-worker.js) ============================== */
const STRAVA_CFG = { clientId: "289907", worker: IL_WORKER };   // both public; IL_WORKER is in report.js
const STRAVA_EVERY = 30 * 60e3, STRAVA_DAYS = 60;
function stravaReady() { return !!(STRAVA_CFG.clientId && STRAVA_CFG.worker); }
async function stravaCall(path, body) {
  const r = await fetch(STRAVA_CFG.worker + path, { method: body ? "POST" : "GET",
    headers: { Authorization: `Bearer ${await Sync.idToken()}`, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || `HTTP ${r.status}`), { code: j.error });
  return j;
}
function stravaConnect() {
  const state = crypto.randomUUID();
  try { sessionStorage.setItem("il-strava-state", state); } catch {}
  const back = location.origin + location.pathname;
  location.href = `https://www.strava.com/oauth/authorize?client_id=${STRAVA_CFG.clientId}&response_type=code&approval_prompt=auto`
    + `&scope=activity:read_all&redirect_uri=${encodeURIComponent(back)}&state=${state}`;
}
// Coming back from Strava: ?code=…&scope=…&state=… (or ?error=access_denied)
(function stravaReturn() {
  const q = new URLSearchParams(location.search);
  if (!q.has("state") || !(q.has("code") || q.has("error"))) return;
  let expected = null; try { expected = sessionStorage.getItem("il-strava-state"); sessionStorage.removeItem("il-strava-state"); } catch {}
  history.replaceState(null, "", location.pathname);
  if (q.get("error")) S.stravaErr = "Strava connection cancelled.";
  else if (q.get("state") !== expected) S.stravaErr = "Connect Strava again from this same browser tab.";
  else if (!/activity:read/.test(q.get("scope") || "")) S.stravaErr = "Strava needs “View data about your activities” ticked. Connect again.";
  else S.stravaPending = { code: q.get("code"), scope: q.get("scope") };
  if (q.get("error") || S.stravaErr) { S.tab = "settings"; S.setupPage = "connections"; }
})();
async function stravaSync(force = false) {
  if (!stravaReady() || !window.Sync?.state.user || !DB) return;
  try {
    if (S.stravaPending) {
      const p = S.stravaPending; S.stravaPending = null; S.stravaErr = null;
      const r = await stravaCall("/strava/exchange", p);
      await DB.doc("connectors/strava").set({ source: "strava", updated: new Date(0).toISOString(), athlete: r.athlete?.firstname || "", activities: [] });
      force = true; toast("Strava connected");
    }
    let cur = S.connectors.strava;
    if (!cur) return;
    if (force || Date.now() - Date.parse(cur.updated) >= STRAVA_EVERY) {
      const after = Math.floor((Date.now() - STRAVA_DAYS * 864e5) / 1000);
      const { activities } = await stravaCall(`/strava/activities?after=${after}`);
      const old = new Map((cur.activities || []).map(a => [a.id, a]));   // keep Zone 2 minutes already worked out
      S.stravaErr = null;
      cur = { ...cur, updated: new Date().toISOString(), activities: activities.map(a => { const o = old.get(a.id); return o?.z2key ? { ...a, z2: o.z2, z2key: o.z2key } : a; }) };
      await DB.doc("connectors/strava").set(cur);
    }
    await stravaZone2(cur);
  } catch (e) {
    if (e.code === "not_connected") { S.stravaErr = "Strava access ended. Connect again."; await DB.doc("connectors/strava").delete(); }
    else S.stravaErr = e.code === "rate_limited" ? "Strava is busy. It will try again later." : `Strava: ${e.message}`;
    applyConnectors(); render();
  }
}
// Walks count toward cardio minutes only for their time in Zone 2 (bouts of Z2_BOUT+ minutes), worked out from the heart-rate stream.
// Walks whose max HR never reached the zone are settled without asking Strava; the rest go 10 per sync.
const Z2_BOUT = 10;
async function stravaZone2(doc) {
  const z = S.settings.hrZ2, key = z ? `${z.lo}-${z.hi}` : null;
  if (!key) return;
  const todo = (doc.activities || []).filter(a => CARDIO_SPORTS_EXCL.has(a.sport) && "maxhr" in a && a.z2key !== key);
  if (!todo.length) return;
  const could = a => a.maxhr >= z.lo && a.moving >= Z2_BOUT * 60;
  const ask = todo.filter(could).sort((a, b) => b.start_local.localeCompare(a.start_local)).map(a => a.id).slice(0, 10);   // newest first: this week matters most
  const { zone2 } = ask.length ? await stravaCall("/strava/zone2", { ids: ask, lo: z.lo, hi: z.hi, bout: Z2_BOUT }) : { zone2: {} };
  const set = new Map([...todo.filter(a => !could(a)).map(a => [a.id, 0]), ...Object.entries(zone2)]);
  if (!set.size) return;
  await DB.doc("connectors/strava").set({ ...doc, activities: doc.activities.map(a => set.has(a.id) ? { ...a, z2: set.get(a.id), z2key: key } : a) });
}
async function stravaDisconnect() {
  try { await stravaCall("/strava/disconnect", {}); } catch {}
  if (S.connectors.strava) await DB.doc("connectors/strava").delete();
}
function renderStravaActions() {
  if (!stravaReady() || !window.Sync?.state.user) return "";
  return S.connectors.strava
    ? `<div class="actions" style="margin-top:0"><button class="btn" data-act="sv-sync">Refresh Strava</button><button class="btn ghost" data-act="sv-off">Disconnect Strava</button></div>`
    : `<div class="actions" style="margin-top:0"><button class="btn" data-act="sv-on" style="background:#FC5200;border-color:#FC5200;color:#fff">Connect with Strava</button></div>
       <p class="small muted" style="margin:0">Easiest from a computer's browser. Once connected, it works on all your devices.</p>`;
}
window.addEventListener("il-user", () => stravaSync());
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") stravaSync(); });
setInterval(() => stravaSync(), 5 * 60e3);
document.addEventListener("click", async ev => {
  const b = ev.target.closest("[data-act^=sv-]"); if (!b) return;
  if (b.dataset.act === "sv-on") stravaConnect();
  if (b.dataset.act === "sv-sync") { await stravaSync(true); toast(S.stravaErr || "Strava refreshed"); }
  if (b.dataset.act === "sv-off") { await stravaDisconnect(); S.stravaErr = null; applyConnectors(); render(); toast("Strava disconnected"); }
});

boot();   // last: everything it needs is loaded now
