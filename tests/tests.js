/* Runs in a real browser against the real app code. Open this page directly, or run tools/run_tests.py. */
(() => {
const results = [];
const test = (name, fn) => { try { fn(); results.push({ name, ok: true }); } catch (e) { results.push({ name, ok: false, msg: e.message }); } };
const eq = (got, want, what = "") => { if (JSON.stringify(got) !== JSON.stringify(want)) throw new Error(`${what} got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`); };
const near = (got, want) => { if (Math.abs(got - want) > .05) throw new Error(`got ${got}, want ${want}`); };
const ok = (v, what) => { if (!v) throw new Error(what || "expected true"); };

const today = dayKey(new Date()), ago = n => addDays(today, -n);
const sets = (w, r, n = 3) => Array.from({ length: n }, () => ({ w, r, done: true, t: 1 }));
const entry = (ex, w, r, effort = "solid", n = 3) => ({ ex, effort, sets: sets(w, r, n) });
const session = (day, ...entries) => ({ [day]: { date: day, entries } });
// Run fn with this data in place of the app's state, then put everything back
function scene(state, fn) {
  const keys = ["sessions", "cardio", "health", "routines", "custom", "settings", "tape", "tests"], saved = Object.fromEntries(keys.map(k => [k, S[k]]));
  Object.assign(S, { sessions: {}, cardio: [], health: {}, routines: {}, custom: {}, settings: { unit: "lb" }, tape: {}, tests: {} }, state);
  try { return fn(); } finally { Object.assign(S, saved); }
}

function run() {
  test("estimate: Epley from weight and reps", () => { near(e1rm(50, 5), 58.33); near(e1rm(100, 1), 100); eq(e1rm(0, 5), 0); eq(e1rm(50, 0), 0); });
  test("estimate: reps past 12 add nothing", () => { eq(e1rm(50, 16), e1rm(50, 12)); ok(e1rm(50, 12) > e1rm(50, 11)); ok(e1rm(60, 8) > e1rm(50, 16)); });
  test("estimate: the effort tag doesn't change it", () => {
    const score = effort => entryScore(entry("deadlift", 50, 5, effort), exById("deadlift"));
    eq(score("easy"), score("hard")); eq(score("solid"), score(undefined));
  });
  test("estimate: only ticked sets count", () => {
    const e = entry("deadlift", 50, 5); e.sets.push({ w: 200, r: 5, done: false });
    near(entryScore(e, exById("deadlift")), 58.33);
  });
  test("new best: identical sets with an easier tag aren't one", () => scene({
    sessions: { ...session(ago(7), entry("deadlift", 50, 5, "solid")), ...session(today, entry("deadlift", 50, 5, "easy")) } },
    () => ok(!coach(today).msgs.some(m => m.t.startsWith("New best")))));
  test("new best: heavier sets are one", () => scene({
    sessions: { ...session(ago(7), entry("deadlift", 50, 5)), ...session(today, entry("deadlift", 60, 5)) } },
    () => ok(coach(today).msgs.some(m => m.t.startsWith("New best")))));
  test("best set: the set behind the estimate, first time reached", () => scene({
    sessions: { ...session(ago(9), entry("bb_row", 50, 16, "easy", 1)), ...session(ago(3), entry("bb_row", 60, 8)), ...session(ago(1), entry("bb_row", 50, 16, "solid", 1)) } },
    () => { const b = bestSet("bb_row"); eq([b.w, b.r, b.day], [60, 8, ago(3)]); }));
  test("best set: a tie goes to the first time reached", () => scene({
    sessions: { ...session(ago(9), entry("bb_row", 50, 16, "easy", 1)), ...session(ago(3), entry("bb_row", 50, 13)) } },
    () => { const b = bestSet("bb_row"); eq([b.w, b.r, b.day], [50, 16, ago(9)]); }));
  // Past 12 reps the estimate stands still; the extra reps still count as progress
  const flies = { ...session(ago(35), entry("rev_fly", 8, 12)), ...session(ago(16), entry("rev_fly", 8, 15)), ...session(today, entry("rev_fly", 8, 16)) };
  test("reps past 12: more at the same weight is a new best, in the coach and the week review", () => scene({ sessions: flies }, () => {
    const m = coach(today).msgs.find(m => m.t.startsWith("New best")); ok(m && m.t.includes("8 lb per hand × 16"), m?.t);
    const b = weekReview(today).bests.rev_fly; ok(b?.reps); eq(bestText(b, exById("rev_fly")), "8 lb each × 16");
    const s = bestSet("rev_fly"); eq([s.w, s.r], [8, 16]);
  }));
  test("reps past 12: the trend counts them as up, not flat", () => scene({ sessions: flies }, () => {
    const t = liftTrend("rev_fly", today); eq([t.pct, t.reps, t.trend.arrow, t.trend.amount, t.trend.cls], [0, 4, "↑", "4 reps", "up"]);
    S.progPage = null; const h = renderProgress(); ok(/<b>1<\/b> lift up/.test(h), "up count"); ok(!h.includes("flat"), "called flat");
  }));
  test("trend: a lift not done in four weeks has none, rather than flat against itself", () => scene({
    sessions: { ...session(ago(50), entry("db_curl", 15, 8)), ...session(ago(32), entry("db_curl", 18, 8)) } }, () => {
    const t = liftTrend("db_curl", today); eq([t.pct, t.trend], [null, null]); S.progPage = null; ok(!renderProgress().includes("flat"));
    ok(renderStrength(today).includes("—")); ok(renderLift("db_curl", today));
  }));
  test("reps past 12: the same reps, or many reps at a lighter weight, aren't a new best", () => {
    const best = (...rows) => scene({ sessions: Object.assign({}, ...rows) }, () => coach(today).msgs.some(m => m.t.startsWith("New best")));
    eq(best(session(ago(7), entry("rev_fly", 8, 16)), session(today, entry("rev_fly", 8, 16))), false);
    eq(best(session(ago(7), entry("lateral", 13, 9)), session(today, entry("lateral", 8, 20))), false);
  });
  test("per hand: doubled against bodyweight, barbell lifts aren't", () => {
    eq(bodyweightRatio("db_curl", 20, 160), .25); eq(bodyweightRatio("bb_curl", 40, 160), .25); eq(bodyweightRatio("db_row", 40, 160), .25);
  });

  const bigGear = { unit: "lb", equip: { have: ["barbell", "plates", "ezbar", "dumbbells"], max: { barbell: 150, ezbar: 150, dumbbells: 50 } } };
  test("gear: the default 50 lb cap applies only until you change it", () => {
    scene({}, () => eq(capLb("deadlift"), 50));
    scene({ settings: bigGear }, () => { eq(capLb("deadlift"), 150); eq(capLb("db_curl"), 50); });
    scene({ settings: { unit: "lb", equip: { have: ["barbell"], max: { barbell: 0 } } } }, () => eq(capLb("deadlift"), null));
  });
  test("gear: raising the cap ends rep-only progress", () => {
    const sessions = session(ago(2), { ...entry("deadlift", 50, 5), rLo: 5, rHi: 5 });
    scene({ sessions }, () => { ok(atCap("deadlift")); ok(progression("deadlift").capped); });
    scene({ sessions, settings: bigGear }, () => { ok(!atCap("deadlift")); const p = progression("deadlift"); ok(!p.capped); ok(p.bump > 0, "should add weight"); });
  });
  const plateGear = (pairs, bar = 20, extra = {}) => ({ unit: "lb", ...extra, equip: { ...bigGear.equip, load: { unit: "lb", bar: { barbell: bar, ezbar: 15 }, plates: Object.fromEntries(Object.entries(pairs).map(([w, n]) => [w.includes("kg") || w.includes("lb") ? w : w + "lb", n])) } } });
  const ws = side => side.map(p => p.w);
  test("plates: none shown until the bar weight and plates are entered", () => {
    scene({ settings: bigGear }, () => eq(plateKit("deadlift"), null));
    scene({ settings: plateGear({}) }, () => eq(plateKit("deadlift"), null));
    scene({ settings: bigGear }, () => eq(plateLoad().mode, "max"));
    scene({ settings: plateGear({ 10: 2 }) }, () => { eq(plateKit("deadlift").bar, 20); eq(plateKit("db_curl"), null); eq(plateKit("pullup"), null); });
  });
  test("plates: fewest plates per side, heaviest first", () => scene({ settings: plateGear({ 25: 1, 10: 2, 5: 2, 2.5: 1 }) }, () => {
    const k = plateKit("deadlift");
    eq(ws(platesFor(95, k).side), [25, 10, 2.5]); eq(platesFor(20, k).side, []); eq(ws(platesFor(60, k).side), [10, 10]);
    eq(ws(platesFor(110, k).side), [25, 10, 10]); eq(ws(platesFor(105, k).side), [25, 10, 5, 2.5]); eq(plateTxt(platesFor(95, k).side), "25 + 10 + 2.5 lb");
  }));
  test("plates: a weight the plates can't make offers the nearest two", () => scene({ settings: plateGear({ 10: 2, 5: 1 }) }, () => {
    const p = platesFor(47.5, plateKit("deadlift")); ok(!p.exact); eq([p.below, p.above], [40, 50]);
    eq(platesFor(200, plateKit("deadlift")).below, 70);
  }));
  test("loads: Just the max ignores the plates", () => scene({ settings: plateGear({ 10: 2 }) }, () => {
    eq(plateLoad().mode, "plates", "defaults to plates once a bar weight is in");
    S.settings.equip.load.mode = "max"; eq(plateKit("deadlift"), null); eq(capLb("deadlift"), 150); eq(warmups("deadlift", 100).map(x => x.w), [40, 60, 80]);
  }));
  test("loads: the max is worked out from bar and plates, capped by the limit", () => scene({ settings: plateGear({ 45: 1, 25: 1, 10: 2 }) }, () => {
    eq(capLb("deadlift"), 20 + 2 * (45 + 25 + 20));
    S.settings.equip.load.limit = { barbell: 150 }; eq(capLb("deadlift"), 150);
    const P = platesFor(160, plateKit("deadlift")); ok(!P.exact); eq(P.above, null);
  }));
  test("loads: no plates entered keeps the typed max", () => scene({ settings: plateGear({}) }, () => eq(capLb("deadlift"), 150)));
  test("dumbbells: loadable handles; two-dumbbell lifts get half the pairs each", () => scene({ settings: plateGear({ 10: 2, 5: 1, 2.5: 2 }, 20, {}) }, () => {
    S.settings.equip.load.bar.dumbbells = 5;
    const two = plateKit("db_curl"), one = plateKit("db_row");
    ok(two.two && !one.two);
    eq(capLb("db_curl"), 5 + 2 * (10 + 2.5)); eq(capLb("db_row"), 5 + 2 * (20 + 5 + 5));
    eq(ws(platesFor(25, two).side), [10]); eq(ws(platesFor(45, one).side), [10, 10]);
    S.settings.equip.load.bar.dumbbells = 0; eq(plateKit("db_curl"), null); eq(capLb("db_curl"), 50, "fixed dumbbells keep the typed max");
  }));
  test("plates: the EZ bar uses its own weight", () => scene({ settings: plateGear({ 10: 2 }) }, () => eq(plateKit("bb_curl").bar, 15)));
  test("plates: kg plates", () => scene({ settings: plateGear({ "20kg": 1, "1.25kg": 1 }, 20 * LB_PER_KG) }, () => {
    const k = plateKit("deadlift"); eq(ws(platesFor(62.5 * LB_PER_KG, k).side), [20, 1.25]); eq(plateTxt(platesFor(62.5 * LB_PER_KG, k).side), "20 + 1.25 kg");
  }));
  test("plates: 15s are a standard lb size", () => { ok(PLATE_SIZES.lb.includes(15)); scene({ settings: plateGear({ 15: 1, 10: 1 }) }, () => eq(ws(platesFor(70, plateKit("deadlift")).side), [15, 10])); });
  test("plates: lb and kg mixed on one bar, each plate named with its unit", () => scene({ settings: plateGear({ "20kg": 1, 10: 1, 2.5: 1 }) }, () => {
    const k = plateKit("deadlift"), lb = 20 + 2 * (20 * LB_PER_KG + 10), P = platesFor(lb, k);
    ok(P.exact); eq(plateTxt(P.side), "20 kg + 10 lb");
    ok(platesFor(Math.round(lb), k).exact, "within rounding of the lb number counts");
    const Q = platesFor(100, k); ok(!Q.exact); ok(Q.below < 100 && Q.above > 100);
  }));
  test("plates: an odd size you add yourself", () => scene({ settings: plateGear({ "7.5lb": 1 }) }, () => eq(ws(platesFor(35, plateKit("deadlift")).side), [7.5])));
  test("plates: the first version's single-unit pairs still read", () => scene({ settings: { ...bigGear, equip: { ...bigGear.equip, load: { unit: "kg", bar: { barbell: 44 }, pairs: { 20: 1 } } } } }, () => {
    eq(plateLoad().plates, { "20kg": 1 }); ok(plateKit("deadlift").sizes[0].u === "kg");
  }));
  test("warm-ups: a loadable ramp for main lifts only", () => scene({ settings: plateGear({ 25: 1, 10: 2, 5: 2, 2.5: 1 }) }, () => {
    eq(warmups("deadlift", 100).map(x => [x.w, x.r]), [[40, 8], [60, 5], [80, 3]]);
    eq(warmups("deadlift", 60).map(x => [x.w, x.r, x.bar]), [[20, 8, true], [35, 5, false]]);
    eq(warmups("db_curl", 100), []); eq(warmups("deadlift", 30), []);
  }));
  test("warm-ups: no plates entered rounds down to the step; can be switched off", () => {
    scene({ settings: bigGear }, () => eq(warmups("deadlift", 100).map(x => x.w), [40, 60, 80]));
    scene({ settings: { ...bigGear, warmups: false } }, () => eq(warmups("deadlift", 100), []));
  });
  test("warm-ups: never logged as sets, so the estimate ignores them", () => {
    const e = { ...entry("deadlift", 50, 5), wu: [0, 1] }; near(entryScore(e, exById("deadlift")), 58.33);
  });
  test("gear: missing gear blocks the exercise",() => scene({ settings: bigGear }, () => { ok(!canDo("squat")); ok(canDo("db_curl")); }));

  const stalled = sessions => scene({ sessions, settings: bigGear }, () => coach(today).msgs.some(m => m.t.includes("hasn't moved")));
  test("stall: moving up in weight isn't one, even if the estimate is flat", () => eq(stalled({ ...session(ago(25), entry("bb_row", 50, 16)), ...session(ago(10), entry("bb_row", 50, 13)), ...session(ago(5), entry("bb_row", 50, 13)), ...session(ago(1), entry("bb_row", 60, 8)) }), false));
  test("stall: more reps at the same weight isn't one", () => eq(stalled({ ...session(ago(25), entry("bb_row", 60, 8)), ...session(ago(22), entry("bb_row", 60, 8)), ...session(ago(5), entry("bb_row", 60, 8)), ...session(ago(1), entry("bb_row", 60, 9)) }), false));
  test("stall: the same weight and reps for weeks is one", () => eq(stalled({ ...session(ago(25), entry("bb_row", 50, 8)), ...session(ago(22), entry("bb_row", 50, 8)), ...session(ago(5), entry("bb_row", 50, 8)), ...session(ago(1), entry("bb_row", 50, 8)) }), true));

  test("in range: inclusive at both ends; no minimum means any real work counts", () => {
    const M = MUSCLES.lats; eq(inRange("lats", M.lo - .5), false); eq(inRange("lats", M.lo), true); eq(inRange("lats", M.hi), true); eq(inRange("lats", M.hi + .5), false);
    const none = Object.keys(MUSCLES).find(m => !MUSCLES[m].lo); eq(inRange(none, 0), false); eq(inRange(none, .25), false); eq(inRange(none, 1), true); eq(inRange(none, MUSCLES[none].hi + 1), false);
  });
  test("in range: only the right names turn green on the page", () => scene({ sessions: session(ago(1), entry("bb_row", 50, 8, "solid", 12)) }, () => {
    const box = document.createElement("div"); box.innerHTML = renderMuscleBars(today);
    const green = [...box.querySelectorAll(".inrange")].map(e => e.textContent);
    ok(green.includes(MUSCLES.lats.n), "lats"); ok(!green.includes(MUSCLES.quads.n), "quads");
  }));

  test("in range: the week map's count matches its green muscles, no-minimum ones included", () => scene({ sessions: session(ago(1), entry("wrist_curl", 20, 12, "solid", 3)) }, () => {
    const b = document.createElement("div"); b.innerHTML = renderWeekMap(today);
    const v = b.querySelector(".wkverdict b").textContent;
    eq(v, `1 of ${Object.keys(MUSCLES).filter(m => MUSCLES[m].lo > 0).length + 1}`, "forearms count once trained");
  }));
  test("review: counts lifts, cardio and range against targets", () => scene({
    settings: { unit: "lb", week: { lifts: 3, cardio: 3, cardioMin: 100 } },
    sessions: { ...session(ago(1), entry("bb_row", 50, 8, "solid", 12)), ...session(ago(3), entry("deadlift", 50, 5)), ...session(ago(8), entry("deadlift", 40, 5)) },
    cardio: [{ id: "a", name: "Row", sport: "Rowing", day: ago(2), t: 1, mins: 30, re: 20, muscles: {} }] }, () => {
    const R = weekReview(today);
    eq([R.lifts, R.liftsT, R.mins, R.minsT], [2, 3, 30, 100]);
    ok(!R.below.includes("lats")); ok(R.below.includes("chest"));
    eq(R.inRange + R.below.length + R.over.filter(m => MUSCLES[m].lo > 0).length, R.muscles, "every muscle is in one group");
  }));
  test("review: new bests only from this week, against earlier history", () => scene({
    sessions: { ...session(ago(10), entry("deadlift", 40, 5)), ...session(ago(8), entry("rdl", 40, 8)), ...session(ago(2), entry("deadlift", 60, 5), entry("rdl", 30, 8)), ...session(ago(1), entry("lunge", 20, 8)) } }, () => {
    eq(Object.keys(weekReview(today).bests), ["deadlift"]);
  }));
  test("review: the focus picks the most urgent thing", () => {
    scene({ sessions: session(ago(1), entry("bb_row", 50, 8, "solid", 40)) }, () => ok(weekReview(today).focus.startsWith("Ease off")));
    scene({}, () => ok(weekReview(today).focus.includes("more lift")));
    scene({ settings: { unit: "lb", week: { lifts: 0, cardio: 0, cardioMin: 100 } } }, () => ok(weekReview(today).focus.startsWith("Add cardio")));
    scene({ settings: { unit: "lb", week: { lifts: 0, cardio: 0, cardioMin: 0 } } }, () => ok(weekReview(today).focus.startsWith("Add sets")));
  });

  const weighIns = rows => Object.fromEntries(rows.map(([n, w]) => [ago(n), { weightLb: w }]));
  const steady = (from, perWk) => Array.from({ length: Math.floor(from / 2) + 1 }, (_, i) => [from - i * 2, 155 + (i * 2) * perWk / 7]);
  const nutrition = (...daysAgo) => ({ unit: "lb", nutrition: { goal: "bulk", kcal: 3200, changes: daysAgo.map(n => ({ day: ago(n), delta: 200, perWk: .2, kcal: 3200 })) } });
  test("trend: a calorie change doesn't restart it", () => scene({ health: weighIns(steady(40, .3)), settings: nutrition(9) }, () => near(+fuel(today).tr.perWk.toFixed(2), .3)));
  test("trend: a few high days after a change barely move it", () => {
    const rows = [...steady(40, .2).filter(r => r[0] > 4), [3, 158], [2, 158], [1, 158], [0, 158]];
    scene({ health: weighIns(rows), settings: nutrition(9) }, () => ok(fuel(today).tr.perWk < 1, `read ${fuel(today).tr.perWk}`));
  });
  test("trend: too soon after a change, no nudge", () => scene({ health: weighIns(steady(40, -.5)), settings: nutrition(9) }, () => { const F = fuel(today); eq(F.status, "settling"); eq(F.nudge, null); }));
  test("trend: after 14 days a nudge comes, and stays modest", () => {
    scene({ health: weighIns(steady(40, -2)), settings: nutrition(14) }, () => { const F = fuel(today); eq(F.status, "low"); eq(F.nudge.delta, 250); });
    scene({ health: weighIns(steady(40, 2)), settings: nutrition(14) }, () => { const F = fuel(today); eq(F.status, "high"); eq(F.nudge.delta, -250); });
  });
  test("trend: on target asks for nothing", () => scene({ health: weighIns(steady(40, .35)), settings: nutrition() }, () => { const F = fuel(today); eq(F.status, "ok"); eq(F.nudge, null); }));
  test("trend: under 2 weeks of weigh-ins isn't enough", () => scene({ health: weighIns(steady(12, 3)), settings: nutrition() }, () => { const F = fuel(today); eq(F.status, "unknown"); eq(F.nudge, null); }));
  test("trend: a long gap in weigh-ins is reported", () => {
    scene({ health: weighIns(steady(40, .3).filter(r => r[0] > 25 || r[0] < 15)), settings: nutrition() }, () => { const g = fuel(today).tr.gap; ok(g && g.days > 7, "gap"); eq(g.from, ago(25)); eq(g.to, ago(15)); });
    scene({ health: weighIns(steady(40, .3)), settings: nutrition() }, () => eq(fuel(today).tr.gap, null));
  });
  test("trend: the card shows the state in words", () => scene({ health: weighIns(steady(40, .3)), settings: nutrition(9) }, () => { const h = renderFuel(today); ok(h.includes("Too soon to judge")); ok(h.includes("last 6 weeks")); }));

  test("look-ahead: leaves your data untouched", () => scene({
    sessions: session(ago(2), entry("deadlift", 50, 5)),
    routines: { r: { id: "r", name: "R", items: [{ ex: "deadlift", sets: 3, r: 5, w: 50 }] } } }, () => {
    const before = JSON.stringify([S.sessions, S.cardio]);
    const days = forecast(today, 4);
    eq(days.length, 4); eq(JSON.stringify([S.sessions, S.cardio]), before);
  }));
  test("look-ahead: never lifts two days running", () => scene({
    routines: { r: { id: "r", name: "R", items: [{ ex: "deadlift", sets: 3, r: 5, w: 50 }] } } }, () => {
    const days = forecast(today, 6);
    days.forEach((d, i) => { if (i) ok(!(d.p.kind === "lift" && days[i - 1].p.kind === "lift"), `${d.day} follows a lift`); });
  }));
  test("progress page renders with best set and per-hand labels", () => scene({
    sessions: session(ago(1), entry("db_curl", 20, 10)), settings: { unit: "lb" },
    health: { [ago(1)]: { weightLb: 160 } } }, () => {
    const saved = S.progPage; S.progPage = "lift:db_curl";
    try { const html = renderProgress(); ok(html.includes("from 20 × 10"), "best set"); ok(html.includes("lb each"), "per hand"); ok(html.includes("both hands"), "bodyweight"); }
    finally { S.progPage = saved; }
  }));

  test("week strip: seven days around today, logged and planned marks", () => scene({
    sessions: session(ago(1), entry("deadlift", 50, 5)), cardio: [{ id: "c", name: "Run", sport: "Run", day: today, t: 1, mins: 30, re: 40, muscles: {} }],
    routines: { r: { id: "r", name: "R", items: [{ ex: "deadlift", sets: 3, r: 5, w: 50 }] } } }, () => {
    const days = weekDays(today, today), plans = weekPlans(days, today);
    eq(days.length, 7); eq(days[3], today);
    eq(dayMarks(ago(1), today, plans)[0], { k: "lift", done: true });
    ok(dayMarks(today, today, plans).some(m => m.k === "cardio" && m.done && m.mins === 30), "today's cardio");
    ok(dayMarks(addDays(today, 1), today, plans).every(m => !m.done), "future days are only planned");
    eq(weekDays(ago(20), today)[3], ago(20), "far from today, it centres on the chosen day");
  }));
  test("week strip: a future tile and that day's view show the same plan", () => scene({
    routines: { r: { id: "r", name: "R", items: [{ ex: "deadlift", sets: 3, r: 5, w: 50 }] } } }, () => {
    const saved = S.day, k = addDays(today, 2); S.day = k;
    try { const p = weekPlans(weekDays(k, today), today)[k]; ok(renderToday().includes(esc(p.title)), p.title); } finally { S.day = saved; }
  }));
  test("body map: every muscle and joint has a place", () => {
    const drawn = new Set([...BM_FRONT, ...BM_BACK].map(r => r[0]));
    eq(Object.keys(MUSCLES).filter(m => !drawn.has(m)), []); eq(JOINT_ORDER.filter(j => !BM_JOINT[j]), []);
  });
  test("body map: fatigued muscles are hatched and joints flagged, with words for screen readers", () => scene({
    sessions: Object.assign({}, ...[0, 1, 2].map(i => { const e = entry("lunge", 50, 20, "hard", 10); e.sets.forEach(x => x.t = Date.now() - i * 864e5); return session(ago(i), e); })) }, () => {
    const html = renderBodyMap(coach(today), today);
    ok(html.includes("url(#bm-hatch)"), "hatch"); ok(/aria-label="Body map\. Fatigued: /.test(html), "summary"); ok(html.includes("bmj"), "joint marker");
  }));
  test("today: a finished run is reported once", () => scene({
    cardio: [{ id: "c", name: "Lunch Run", sport: "Run", day: today, t: 1, mins: 51, re: 55, muscles: {} }],
    settings: { unit: "lb", week: { lifts: 0, cardio: 3 } } }, () => {
    const saved = S.day; S.day = today;
    try { const h = renderToday(); if (h.includes("Lunch Run")) { eq((h.match(/51′/g) || []).length <= 2, true, "minutes repeated"); ok(!h.includes("Cardio done:"), "old title"); } } finally { S.day = saved; }
  }));

  const walk = (day, z2, id = "w" + day) => ({ id, name: "Morning Walk", sport: "Walk", day, t: 1, mins: 52, re: 23, z2, muscles: {} });
  const cardioWeek = { unit: "lb", week: { lifts: 0, cardio: 3, cardioMin: 90 } };
  test("walks: 15+ Zone 2 minutes make a session, counted by those minutes", () => scene({ cardio: [walk(ago(1), 31), walk(ago(2), 10), walk(ago(3), 0)] }, () => {
    eq(cardioOn(ago(6), today).length, 1); eq(cardioMinutes(ago(6), today), 41);
  }));
  test("walks: the long build uses Zone 2 minutes, not the whole walk", () => scene({ settings: cardioWeek, cardio: [walk(ago(10), 31)] }, () => {
    eq(planDay(today).mins, 40);
  }));
  test("today: a walk that covers the planned minutes marks cardio done", () => scene({ settings: cardioWeek, cardio: [walk(today, 31)] }, () => {
    const p = planDay(today); eq(p.kind, "done"); eq(p.cardio.id, "w" + today);
    const saved = S.day; S.day = today; try { ok(renderToday().includes("counts as a Zone 2 session")); } finally { S.day = saved; }
  }));
  test("today: fewer minutes than planned is partly done", () => scene({ settings: cardioWeek, cardio: [walk(today, 18)] }, () => {
    const p = planDay(today); eq(p.kind, "cardio"); eq(p.partial, { done: 18, want: 25 }); ok(p.title.startsWith("Partly done: 18 of 25"), p.title);
  }));
  test("today: the after-lifting cardio is ticked off by today's cardio", () => {
    const old = Object.assign({}, ...[8, 10, 12, 14, 16, 18].map(i => session(ago(i), entry("deadlift", 50, 5))));
    const st = extra => ({ settings: { unit: "lb", week: { lifts: 3, cardio: 3, cardioMin: 90 } }, sessions: { ...old, ...session(today, entry("deadlift", 50, 5)) }, ...extra });
    scene(st({}), () => { const a = planDay(today).addon; ok(a && !a.done, "still to do after lifting"); });
    scene(st({ cardio: [walk(today, 25)] }), () => { const a = planDay(today).addon; ok(a && a.done, "covered by the walk"); });
  });

  test("readiness: the ring shows with a score, pills without one", () => {
    const h = readinessRing({ readiness: 86, sleepScore: 78, sleepHours: 9.4, hrv: 47, bodyBatteryWake: 97 }, false, { weightLb: 156.5, bodyFatPct: 15.1 });
    ok(h.includes("Battery"), "battery"); ok(h.includes("15.1% fat"), "weight"); ok(!h.includes("<details"), "nothing folded");
    ok(h.includes('aria-label="Readiness 86 of 100, good"'), "label"); ok(h.includes('stroke-dasharray="86 100"'), "arc"); ok(h.includes("HRV"), "hrv");
    ok(readinessRing({ readiness: 20 }, false, null).includes(", poor"), "poor");
    scene({ health: { [today]: { sleepScore: 70 } } }, () => { const saved = S.day; S.day = today; try { const r = renderToday(); ok(!r.includes("rring"), "no ring"); ok(r.includes("Sleep 70"), "pill"); } finally { S.day = saved; } });
  });
  test("fuel: the cardio extra moves into the fold", () => scene({ cardio: [{ id: "c", name: "Run", sport: "Run", day: today, t: 1, mins: 50, re: 40, muscles: {} }] }, () => {
    const h = fuelLine(today, { kind: "done" }); ok(h.includes("Includes ~"), "in fold"); ok(!h.includes("(incl."), "old text");
  }));
  test("workout: the last-time line only shows when the steppers differ", () => scene({
    sessions: { ...session(ago(3), entry("deadlift", 50, 5)), ...session(today, { ex: "deadlift", id: "e", effort: null, sets: [0, 1, 2].map(() => ({ w: 50, r: 5, done: false })) }) } }, () => {
    const c = adviceCtx(today), e = S.sessions[today].entries[0];
    ok(!renderEntry(e, 0, today, [e], c, true).includes("Same again"), "same");
    e.sets[0].w = 60; ok(renderEntry(e, 0, today, [e], c, true).includes("Same again"), "different");
  }));
  test("workout: a suggested weight is a chip that goes once applied", () => scene({ sessions: session(ago(3), { ...entry("deadlift", 20, 5), effort: "easy" }) }, () => {
    const prog = progression("deadlift", today), e = { id: "e", ex: "deadlift", sets: [{ w: 20, r: 5 }] }, c = adviceCtx(today), h = () => renderEntry(e, 0, today, [e], c, true);
    ok(prog.bump > 0, "bump"); ok(h().includes("upchip"), "chip"); ok(h().includes("hint info target"), "one target line");
    e.sets[0].w = 20 + prog.bump; ok(!h().includes("upchip"), "gone once applied");
  }));
  test("workout: several exercises stay open at once", () => scene({
    sessions: session(today, ...["deadlift", "pushup", "pullup"].map(ex => ({ ex, id: ex, effort: null, sets: [0, 1, 2].map(() => ({ w: 0, r: 5, done: false })) }))) }, () => {
    const saved = [S.exOpen, S.setEdit]; S.exOpen = {}; S.setEdit = null;
    try {
      const es = S.sessions[today].entries, open = () => es.map((e, i) => entryOpen(e, i, es));
      eq(open(), [true, false, false], "the first opens by itself");
      S.exOpen.pushup = true; eq(open(), [true, true, false], "opening B leaves A open");
      es[0].sets[0].done = true; es[1].sets[0].done = true; eq(open(), [true, true, false], "both in progress");
      delete S.exOpen.pushup; eq(open(), [true, true, false], "in-progress ones stay open without being asked");
      es[0].sets.forEach(x => x.done = true); eq(open(), [false, true, false], "a finished one folds, the other stays");
      es[1].sets.forEach(x => x.done = true); eq(open(), [false, false, true], "then the next one opens");
      S.exOpen.deadlift = true; eq(open()[0], true, "a finished one can be reopened");
      const c = adviceCtx(today), line = renderEntry(es[1], 1, today, es, c, true), card = renderEntry(es[2], 2, today, es, c, true);
      ok(line.includes("entry line complete") && line.includes("How did it feel"), "finished line asks effort once"); ok(card.includes("entry open"), "open card");
      eq((card.match(/data-act="r"/g) || []).length, 1, "one set is being edited"); eq((card.match(/class="setline/g) || []).length, 2, "the others are a tap away");
    } finally { [S.exOpen, S.setEdit] = saved; }
  }));
  test("layout: Week, Progress and every Setup page render", () => scene({
    sessions: { ...session(ago(35), entry("deadlift", 50, 5)), ...session(ago(1), entry("deadlift", 60, 5)) }, settings: { unit: "lb", stdSex: "m" }, health: { [ago(1)]: { weightLb: 160 } } }, () => {
    const saved = [S.tab, S.setupPage, S.progPage, S.weekOff, S.day];
    try {
      S.day = today; S.weekOff = 0; const w = renderWeek(); ok(w.includes("dayrow") && w.includes("wkmap") && w.includes("Coach on your week") && w.includes("Coming up"), "week");
      S.weekOff = 1; const w1 = renderWeek(); ok(w1.includes("Week to") && !w1.includes("Coming up") && !w1.includes("Change targets"), "earlier week");
      S.progPage = null; const o = renderProgress(); ok(o.includes('data-v="strength"') && o.includes('data-v="body"') && o.includes('data-v="volume"') && o.includes("↑ 20%"), "overview");
      for (const pg of ["strength", "body", "volume"]) { S.progPage = pg; ok(renderProgress().includes("progback"), pg); }
      S.tab = "settings"; S.setupPage = null; const m = renderSettings(); ok(m.includes("Week targets") && m.includes("Account and backup"), "setup");
      for (const pg of ["goal", "week", "sessions", "equipment", "exercises", "about", "connections", "account"]) { S.setupPage = pg; ok(renderSettings().includes("setupback"), pg); }
      S.tab = "today"; const t = renderToday(); ok(t.includes("bstrip") && t.includes("weekline") && t.includes('class="week"'), "today keeps the strip and gains the week line");
    } finally { [S.tab, S.setupPage, S.progPage, S.weekOff, S.day] = saved; }
  }));
  test("workout: column labels go after three workouts", () => {
    scene({ sessions: { ...session(ago(1), entry("deadlift", 50, 5)), ...session(ago(2), entry("deadlift", 50, 5)) } }, () => ok(!knowsColumns()));
    scene({ sessions: { ...session(ago(1), entry("deadlift", 50, 5)), ...session(ago(2), entry("deadlift", 50, 5)), ...session(ago(3), entry("deadlift", 50, 5)) } }, () => ok(knowsColumns()));
  });
  test("progress: leads with the latest number and its change", () => scene({ sessions: { ...session(ago(35), entry("deadlift", 50, 5)), ...session(ago(1), entry("deadlift", 60, 5)) } }, () => {
    const saved = S.progPage; S.progPage = "lift:deadlift";
    try { const h = renderProgress(); ok(h.includes("↑ 20%"), "trend"); ok(h.includes("in 4 wk"), "window"); ok(h.indexOf("hero") < h.indexOf("chart1"), "order"); } finally { S.progPage = saved; }
  }));

  // Deload. Six weeks of the same three lifts a week, ending yesterday (the gear lets the weight go up)
  const steadyWeeks = (weeks, w = 50) => { let out = {}; for (let i = weeks * 7; i >= 1; i -= 2) out = { ...out, ...session(ago(i), entry("deadlift", w, 5)) }; return out; };
  const R1 = { r: { id: "r", name: "R", items: [{ ex: "deadlift", sets: 4, r: 5, rHi: 8, w: 50 }, { ex: "db_curl", sets: 3, r: 8, rHi: 12, w: 20 }] } };
  test("deload: due after 5 straight full weeks, not before", () => {
    scene({ sessions: steadyWeeks(6), settings: bigGear }, () => { ok(hardWeeks(today) >= 5, "weeks"); ok(deloadDue(today), "due"); ok(coach(today).msgs.some(m => m.t.includes("deload-start")), "button"); });
    scene({ sessions: steadyWeeks(3), settings: bigGear }, () => eq(deloadDue(today), null));
  });
  test("deload: a recent deload or a snooze resets the reminder", () => {
    scene({ sessions: steadyWeeks(6), settings: { ...bigGear, deloads: [{ start: ago(10), end: ago(4) }] } }, () => { ok(hardWeeks(today) < 2); eq(deloadDue(today), null); });
    scene({ sessions: steadyWeeks(6), settings: { ...bigGear, deloadSnooze: addDays(today, 2) } }, () => eq(deloadDue(today), null));
  });
  test("deload: half the sets, no top-ups, and Start lightens the weight", () => scene({ sessions: steadyWeeks(3), routines: R1, settings: { ...bigGear, deloads: [{ start: today, end: addDays(today, 6) }] } }, () => {
    const a = adaptRoutine(S.routines.r, today);
    ok(a.deload); eq(a.items.filter(x => !x.care).map(x => x.sets), [2, 2]); ok(a.items.filter(x => x.care).every(x => x.sets === 1), "care halved too");
    eq(deloadWeight(50, 5), 45); eq(deloadWeight(20, 5), 20, "too coarse a step holds the weight"); eq(deloadWeight(100, 5), 90);
    const p = planDay(today); ok(p.kind !== "lift" || (p.deload && /Deload/.test(p.note) && !p.addon), "plan says so");
  }));
  test("deload: progression and stalls skip deload sessions", () => scene({
    sessions: { ...session(ago(9), { ...entry("deadlift", 60, 8), rLo: 5, rHi: 8 }), [ago(2)]: { date: ago(2), deload: true, entries: [entry("deadlift", 55, 5, "easy", 2)] } }, settings: bigGear }, () => {
    const p = progression("deadlift", today); eq(p.last.day, ago(9)); ok(p.bump > 0, "carries on from the full session");
  }));
  const dlWeek = { ...bigGear, deloads: [{ start: today, end: addDays(today, 6) }] };
  test("deload: each card shows last full session → today's lighter version", () => scene({
    sessions: { ...session(ago(3), { ...entry("deadlift", 100, 8), rLo: 5, rHi: 8 }, entry("pushup", 0, 15)) }, settings: dlWeek }, () => {
    const d = deloadPlan("deadlift", today); eq([d.n, d.w, d.r], [2, 90, 5]);
    const b = deloadPlan("pushup", today); eq([b.n, b.w, b.r], [2, 0, 10], "bodyweight: same load, ⅔ reps");
    const e = newEntry("deadlift", today); eq(e.sets.map(s => [s.w, s.r]), [[90, 5], [90, 5]], "added mid-deload starts light");
    S.sessions[today] = { date: today, deload: true, entries: [e] };
    const c = adviceCtx(today), h = () => renderEntry(e, 0, today, [e], c, true);
    ok(h().includes("Last full:") && h().includes("90 lb × 5, 2 sets"), "line"); ok(!h().includes("Same again"), "no undo button");
    ok(!/Add |Try |Hold the weight/.test(h()), "no progression text"); ok(!h().includes("dlapply"), "matches");
    e.sets[0].w = 100; ok(h().includes("dlapply"), "Use deload after an edit");
  }));
  test("deload: Start fills the deload sets from the last full session", () => scene({
    sessions: session(ago(3), { ...entry("deadlift", 100, 8, "solid", 4), rLo: 5, rHi: 8 }), routines: R1, settings: dlWeek }, () => {
    const it = adaptRoutine(S.routines.r, today).items[0], d = deloadPlan(it.ex, today, it.sets, it.r);
    eq([d.n, d.w, d.r], [2, 90, 5]);
  }));
  test("deload: no PR or volume nudges during the week", () => scene({
    sessions: steadyWeeks(3), health: { [today]: { readiness: 85 } }, settings: { ...bigGear, deloads: [{ start: ago(1), end: addDays(today, 5) }] } }, () => {
    const m = coach(today).msgs; ok(m.some(x => x.t.includes("Deload week</b>, day 2 of 7")), "banner"); ok(!m.some(x => /push for a PR|Light this week/.test(x.t)), "nudges");
  }));
  test("deload: once it's over, the week view stops calling it a deload week", () => {
    scene({ sessions: steadyWeeks(3), settings: { ...bigGear, deloads: [{ start: ago(11), end: ago(5) }] } }, () => {
      eq(deloadScale(ago(6), today), 1, "2 deload days left in the window: judged as a normal week");
      const r = weekReview(today); ok(!r.deload, "not a deload"); ok(!/Deload/.test(r.focus), r.focus);
      ok(!/deload/i.test(renderWeekMap(today)), "body map"); ok(!/eload/.test(renderMuscleBars(today)), "muscle bars");
      ok(weeklyLoad(today).dlT == null, "workload"); ok(JOINT_ORDER.every(j => jointRatios(today)[j].target == null), "joints");
      ok(deloadScale(ago(13), ago(7)) < 1, "the week to 7 days ago was mostly the deload: still marked");
    });
    scene({ sessions: steadyWeeks(3), settings: { ...bigGear, deloads: [{ start: ago(8), end: ago(2) }] } }, () =>
      eq(deloadScale(ago(6), today), 1, "the day after a deload ends, today's week is normal"));
    scene({ sessions: steadyWeeks(3), settings: { ...bigGear, deloads: [{ start: ago(2), end: addDays(today, 4) }] } }, () => {
      const r = weekReview(today); ok(r.deload, "still in it"); ok(/^Deload week/.test(r.focus), r.focus);
    });
  });
  test("coach: a hard walk names its muscles, not an empty list", () => scene({ cardio: [{ day: today, name: "Morning Walk", sport: "Walk", mins: 70, re: 35, muscles: { calves: .3, quads: .2 } }, { day: today, name: "Run", sport: "Run", mins: 30, re: 40, muscles: { quads: .7, calves: .6, hamstrings: .5, glutes: .3 } }] }, () => {
    const t = coach(today).msgs.map(m => m.t).join(" | ");
    ok(t.includes("also lightly loaded your calves and quads."), t); ok(t.includes("loaded your quads, calves and hamstrings."), t); ok(!/your \./.test(t), "empty list");
  }));
  // A steady block with a deload 8–14 days ago: deload sessions are 2 sets at 45
  const withDl = () => { const s = steadyWeeks(6); for (let i = 8; i <= 14; i++) if (s[ago(i)]) s[ago(i)] = { date: ago(i), deload: true, entries: [entry("deadlift", 45, 5, "easy", 2)] }; return s; };
  const dlPast = { ...bigGear, deloads: [{ start: ago(14), end: ago(8) }] };
  test("deload charts: target scales with the deload days in the window", () => scene({ settings: dlWeek }, () => {
    eq(deloadScale(today, addDays(today, 6)), .5); near(deloadScale(ago(3), addDays(today, 3)), 1 - 4 / 7 * .5); eq(deloadScale(ago(14), ago(8)), 1);
  }));
  test("deload charts: usual week leaves deload weeks out, so the week after isn't a spike", () => {
    const [plain, dl] = [steadyWeeks(6), withDl()].map(ss => scene({ sessions: ss, settings: dlPast }, () => ({ u: usualAvg(today, totalSets), j: jointRatios(today).lowerBack.usual })));
    near(dl.u, plain.u); near(dl.j, plain.j);
    eq(usualSpans(today).n, 28, "older days take the deload's place");
  });
  // Breaks: steady training with days lo..hi ago left empty
  const gap = (lo, hi, weeks = 6) => { const s = steadyWeeks(weeks); for (let i = lo; i <= hi; i++) delete s[ago(i)]; return s; };
  test("breaks: a week off is left out of usual and restarts the deload clock", () => {
    const plain = scene({ sessions: steadyWeeks(6), settings: bigGear }, () => ({ u: usualAvg(today, totalSets), j: jointRatios(today).lowerBack.usual }));
    scene({ sessions: gap(8, 14), settings: bigGear }, () => {
      const close = (a, b) => ok(a >= b * .9 && a <= b * 1.1, `${a} vs ${b}`);   // weeks alternate 3 and 4 sessions
      close(usualAvg(today, totalSets), plain.u); close(jointRatios(today).lowerBack.usual, plain.j);
      ok(breakDays(today).has(ago(10)), "the week off is out"); eq(usualSpans(today).n, 28);
      ok(hardWeeks(today) <= 1, "clock restarted"); eq(deloadDue(today), null);
    });
    // Straddling two windows still adds up to about one week missing
    scene({ sessions: gap(4, 10), settings: bigGear }, () => { const u = usualAvg(addDays(today, 7), totalSets); ok(u >= plain.u * .9, `${u} vs ${plain.u}`); });
  });
  // The bug: a break sliding through weekly windows moved the baseline 133 → 80 in three days
  test("breaks: usual stays steady day by day as a break slides past, so a rest day can't raise a joint's ratio", () => {
    scene({ sessions: gap(12, 19, 12), settings: bigGear }, () => {
      const u = [...Array(12)].map((_, i) => usualAvg(ago(11 - i), totalSets));
      const v = [...Array(12)].map((_, i) => jointRatios(ago(11 - i)).lowerBack.usual);
      for (const xs of [u, v]) for (let i = 1; i < xs.length; i++) ok(Math.abs(xs[i] / xs[i - 1] - 1) < .1, `day ${i}: ${xs[i - 1]} → ${xs[i]}`);
    });
  });
  test("joints: a barely loaded joint is compared with the minimum, and says so", () => scene({ sessions: steadyWeeks(6), settings: bigGear, routines: {} }, () => {
    const jr = jointRatios(today); eq(jr.wrist.basis, "floor"); eq(jr.wrist.base, JOINT_FLOOR);
    const t = jointDetail("wrist", jr.wrist); ok(t.includes("80-point minimum") && !t.includes("plan"), t);
  }));
  test("breaks: lifting once a week isn't a string of breaks", () => {
    const ss = {}; for (let i = 0; i < 10; i++) Object.assign(ss, session(ago(1 + i * 7), entry("deadlift", 50, 5)));
    scene({ sessions: ss, settings: bigGear }, () => { eq(breakDays(today).size, 0); near(usualAvg(today, totalSets), totalSets(ago(6), today)); });
  });
  test("breaks: a longer layoff counts, so coming back reads as a step up", () => {
    const plain = scene({ sessions: steadyWeeks(6), settings: bigGear }, () => usualAvg(today, totalSets));
    scene({ sessions: gap(8, 21), settings: bigGear }, () => { ok(usualAvg(today, totalSets) < plain * .7, "usual drops"); eq(breakDays(today).size, 0); });
  });
  test("breaks: welcome back once you're lifting again, until Got it", () => {
    const has = st => scene(st, () => coach(today).msgs.some(m => m.id === "break"));
    ok(has({ sessions: gap(8, 14), settings: bigGear }), "back after a week off");
    ok(!has({ sessions: gap(1, 7), settings: bigGear }), "still off: no welcome yet");
    ok(!has({ sessions: gap(8, 21), settings: bigGear }), "not after a layoff");
    ok(!has({ sessions: steadyWeeks(6), settings: bigGear }), "no break");
    ok(!has({ sessions: gap(8, 14), settings: { ...bigGear, breakAck: ago(1) } }), "acknowledged");
    ok(!has({ sessions: gap(8, 14), settings: { ...bigGear, deloads: [{ start: ago(14), end: ago(8) }] } }), "a deload isn't a break");
  });
  test("breaks: a half week then a week off, right after a deload, still gets the welcome back", () => {
    const ss = gap(2, 8, 8); Object.assign(ss, session(today, entry("deadlift", 50, 5)));
    scene({ sessions: ss, settings: { ...bigGear, deloads: [{ start: ago(27), end: ago(21) }] } }, () => {
      ok(recentBreak(today), "break found"); ok(coach(today).msgs.some(m => m.id === "break"), "welcome back");
      ok(breakDays(addDays(today, 7)).has(ago(4)), "the days off aren't in usual");
    });
  });
  test("breaks: weekly grid marks the light week, without amber", () => scene({ sessions: gap(8, 14), settings: bigGear }, () => {
    const h = renderMuscleWeeks(today); ok(h.includes("h brk"), "header"); ok(h.includes("Light week"), "legend"); ok(!/c lo brk/.test(h), "no amber");
  }));
  test("deload charts: joint and muscle targets only in a deload", () => {
    scene({ sessions: steadyWeeks(6), settings: bigGear }, () => { eq(jointRatios(today).lowerBack.target, null); ok(!renderJointBars(today).includes("dlt")); });
    scene({ sessions: steadyWeeks(6), settings: dlWeek }, () => {
      const r = jointRatios(today).lowerBack; ok(r.target > 0 && r.target < r.base, "target under usual");
      ok(renderJointBars(today).includes("Deload target"), "joint legend"); ok(renderMuscleBars(today).includes("band dl"), "muscle band");
      const R = weekReview(today); eq(R.below, [], "under range is the point"); ok(/Deload week/.test(R.focus), R.focus);
    });
  });
  test("deload charts: weekly grid marks deload columns", () => scene({ sessions: withDl(), settings: dlPast }, () => ok(renderMuscleWeeks(today).includes("c ok dl") || renderMuscleWeeks(today).includes(" dl\""), "dl cells")));
  test("deload charts: strength line skips deload sessions, shows them as ghosts with a pre-deload ref", () => scene({ sessions: withDl(), settings: dlPast }, () => {
    const saved = S.progPage; S.progPage = "lift:deadlift";
    try {
      const html = renderProgress();
      ok(S._chart.ghosts.length > 0 && S._chart.pts.every(p => !S.sessions[p.day].deload), "ghosts off the line");
      eq(S._chart.refs.length, 1, "one pre-deload ref"); ok(S._vchart.ghosts.every(g => g.cap > 0), "volume ceilings");
      ok(!html.includes("↓"), "no fake drop"); ok(html.includes("Pre-deload best"), "legend");
      const el = document.createElement("div"); lineChart(el, S._chart); ok(el.querySelector("circle.ghost") && el.querySelector("line.ref") && el.querySelector(".dlband"), "drawn");
    } finally { S.progPage = saved; }
  }));
  test("coach: every message has a kind, and questions carry buttons", () => scene({ sessions: steadyWeeks(6), settings: bigGear }, () => {
    const m = coach(today).msgs; ok(m.length, "some"); ok(m.every(x => ["ask", "today", "week", "win", "echo"].includes(x.k)), m.filter(x => !x.k).map(x => x.t).join("|"));
    ok(m.filter(x => x.k === "ask").every(x => x.t.includes("data-act")), "asks have buttons"); ok(m.filter(x => x.k === "week").every(x => x.id), "week notes can be quieted");
    ok(m.some(x => x.k === "ask" && x.t.includes("deload-start")), "deload question");
  }));
  test("deload charts: rebound after a deload", () => {
    scene({ sessions: withDl(), settings: dlPast }, () => eq(rebound(today)?.back, ["deadlift"]));
    scene({ sessions: { ...withDl(), ...session(ago(2), entry("deadlift", 40, 5)), ...session(ago(4), entry("deadlift", 40, 5)), ...session(ago(6), entry("deadlift", 40, 5)) }, settings: dlPast },
      () => eq(rebound(today)?.notYet, ["deadlift"]));
  });

  // Strength levels
  const bwAt = (lb, n = 1) => ({ [ago(n)]: { weightLb: lb } });
  test("levels: score is 1 at beginner, 5 at elite, straight-line between", () => {
    const th = [10, 20, 30, 40, 50];
    eq(levelScore(5, th), .5); eq(levelScore(10, th), 1); eq(levelScore(25, th), 2.5); eq(levelScore(60, th), 5);
    eq(levelName(.5), "Below beginner"); eq(levelName(2.5), "Novice"); eq(levelName(5), "Elite");
  });
  test("levels: thresholds scale with bodyweight^2/3; variants are a share of the anchor", () => {
    const at165 = stdThresholds("bench", 165, "m").th; near(at165[2], 165);
    const at200 = stdThresholds("bench", 200, "m").th; ok(at200[2] > 165 && at200[2] / 200 < 1, "heavier: more load, less per pound");
    near(stdThresholds("db_bench", 165, "m").th[2], 165 * .42);
    ok(stdThresholds("bench", 135, "f").th[2] < stdThresholds("bench", 135, "m").th[2]);
    eq(stdThresholds("crunch", 160, "m"), null);
  });
  test("levels: off until standards are chosen, then from the best recent set", () => {
    const sessions = session(ago(3), entry("db_bench", 40, 10));
    scene({ sessions, health: bwAt(155) }, () => eq(liftLevel("db_bench", today), null));
    scene({ sessions, health: bwAt(155), settings: { unit: "lb", stdSex: "m" } }, () => { const l = liftLevel("db_bench", today); eq(l.level, "Novice"); ok(l.next > l.v, "next step is above"); });
    scene({ sessions: session(ago(70), entry("db_bench", 40, 10)), health: bwAt(155), settings: { unit: "lb", stdSex: "m" } }, () => eq(liftLevel("db_bench", today), null, "older than 8 weeks"));
  });
  test("levels: added weight on a pull-up counts as extra reps", () => scene({
    sessions: session(ago(2), entry("pullup", 20, 5)), health: bwAt(160), settings: { unit: "lb", stdSex: "m" } }, () => {
    const l = liftLevel("pullup", today); ok(l.v > 5 && l.v < 12, `got ${l.v}`); eq(l.kind, "reps");
  }));
  const lagScene = { sessions: { ...session(ago(9), entry("db_bench", 60, 8), entry("db_row", 90, 8), entry("db_curl", 35, 8)), ...session(ago(4), entry("goblet", 25, 8)) },
    health: bwAt(155, 9), settings: { ...bigGear, unit: "lb", stdSex: "m", equip: { have: ["dumbbells"], max: { dumbbells: 138 } } } };
  test("levels: a movement a full level behind is flagged, and goes first at Start", () => scene(lagScene, () => {
    const { groups } = strengthLevels(today);
    eq(groups.filter(g => g.lag).map(g => g.k), ["squat"]);
    S.routines = { r: { id: "r", name: "R", items: [{ ex: "db_bench", sets: 3, r: 8, w: 0 }, { ex: "goblet", sets: 3, r: 8, w: 0 }] } };
    const a = adaptRoutine(S.routines.r, today); eq(a.items[0].ex, "goblet"); ok(a.changes.some(c => c.includes("first")));
    S.lvView = "movement"; try { ok(renderLevels(today).includes("lvrow lag"), "card marks it"); } finally { S.lvView = null; }
  }));
  test("levels by muscle: best main-mover lift per muscle, uncovered muscles listed", () => scene(lagScene, () => {
    const { rows } = muscleLevels(today), by = Object.fromEntries(rows.map(r => [r.k, r]));
    eq(by.chest.best.exId, "db_bench"); eq(by.biceps.best.exId, "db_curl"); ok(by.quads.lag, "quads behind");
    ok(!by.calves.covered && !by.calves.best, "no calf standard");
    const h = renderLevels(today); ok(h.includes("By muscle") && h.includes("No standards for") && h.includes("lvrow lag"), "card");
  }));
  test("age: no change 23–39; masters and juniors get lower standards", () => {
    eq(ageCoef(null), 1); eq(ageCoef(30), 1); eq(ageCoef(39), 1); eq(ageCoef(40), 1); eq(ageCoef(50), 1.13); eq(ageCoef(60), 1.34); eq(ageCoef(95), 2.549); eq(ageCoef(16), 1.13); eq(ageCoef(10), 1.23);
    const y = new Date().getFullYear(), sessions = session(ago(3), entry("db_bench", 40, 10)), base = { health: bwAt(155) };
    const at = by => scene({ sessions, ...base, settings: { unit: "lb", stdSex: "m", ...(by ? { birthYear: by } : {}) } }, () => liftLevel("db_bench", today).score);
    eq(at(y - 30), at(null), "30 unchanged"); ok(at(y - 60) > at(y - 30) + .3, "60 scores higher");
  });
  test("age: recovery slows past 40, and deloads come a week sooner from 50", () => {
    const y = new Date().getFullYear();
    scene({ settings: { unit: "lb", birthYear: y - 30 } }, () => eq(recoveryScale(), 1));
    scene({ settings: { unit: "lb", birthYear: y - 60 } }, () => near(recoveryScale(), 1.1));
    const four = { ...bigGear, deloads: [{ start: ago(34), end: ago(28) }] };   // exactly 4 full weeks since the last deload
    scene({ sessions: steadyWeeks(4), settings: { ...four, birthYear: y - 30 } }, () => { eq(hardWeeks(today), 4); eq(deloadDue(today), null); });
    scene({ sessions: steadyWeeks(4), settings: { ...four, birthYear: y - 55 } }, () => ok(deloadDue(today), "due at 4 weeks"));
  });
  test("sources: every source opens with links", () => { for (const k of Object.keys(SOURCES)) { openSource(k); ok($("#help .srcs a"), k); } closeHelp(); });

  // Balanced sessions
  const dbGear = { unit: "lb", week: { lifts: 3, cardio: 0, cardioMin: 0, mode: "auto" }, equip: { have: ["dumbbells", "pullupBar", "bench"], max: { dumbbells: 100 } } };
  test("balanced: one lower, push and pull movement, from gear you have", () => scene({ settings: dbGear }, () => {
    const b = buildSession(today), ids = b.items.map(x => x.ex);
    ok(b.auto); ok(ids.length >= 3, ids.join());
    ok(["squat", "hinge"].includes(exById(ids[0]).pattern), "lower first"); eq(exById(ids[1]).pattern, "push"); eq(exById(ids[2]).pattern, "pull");
    ok(ids.every(canDo), "gear"); ok(!ids.includes("bench") && !ids.includes("squat"), "no rack lifts");
  }));
  test("balanced: alternates movements from one session to the next", () => {
    const first = scene({ settings: dbGear }, () => buildSession(today).items.slice(0, 3).map(x => x.ex));
    const sessions = session(ago(2), ...first.map(id => entry(id, 30, 8)));
    const next = scene({ sessions, settings: dbGear }, () => buildSession(today).items.slice(0, 3).map(x => x.ex));
    first.forEach((id, i) => ok(id !== next[i], `slot ${i}: ${id} twice`));
  });
  test("balanced: an accessory doesn't count as that movement's turn", () => {
    const sessions = { [ago(2)]: { date: ago(2), routine: "auto", slots: ["squat", "hpress", "hpull"], entries: [entry("goblet", 30, 8), entry("db_bench", 30, 8), entry("db_row", 30, 8), entry("sl_rdl", 0, 10)] } };
    scene({ sessions, settings: dbGear }, () => eq(exById(buildSession(today).items[0].ex).pattern, "hinge"));
  });
  test("balanced: no curls when rows and pull-ups already cover biceps", () => {
    const sessions = { ...session(ago(2), entry("db_row", 40, 8, "solid", 4), entry("chinup", 0, 8, "solid", 4)), ...session(ago(4), entry("db_row", 40, 8, "solid", 4)) };
    scene({ sessions, settings: dbGear }, () => ok(!buildSession(today).items.some(x => ["db_curl", "hammer", "bb_curl"].includes(x.ex)), "curls added"));
  });
  test("balanced: a core exercise every session, taking turns between kinds", () => {
    scene({ settings: dbGear }, () => eq(buildSession(today).items.filter(x => coreType(x.ex)).map(x => x.ex), ["plank"]));
    const s1 = session(ago(2), entry("plank", 0, 30));
    scene({ sessions: s1, settings: dbGear }, () => eq(coreType(buildSession(today).items.find(x => coreType(x.ex)).ex), "rotate"));
    const s2 = { ...s1, ...session(ago(1), entry("twist", 0, 12)) };
    scene({ sessions: s2, settings: dbGear }, () => eq(coreType(buildSession(today).items.find(x => coreType(x.ex)).ex), "flex"));
    scene({ sessions: s2, settings: { ...dbGear, prefs: { skip: { situp: { k: "never", since: ago(9) } } } } }, () => ok(!buildSession(today).items.some(x => x.ex === "situp"), "skipped core picked"));
  });
  const curlWeeks = { ...session(ago(30), entry("db_curl", 20, 10)), ...session(ago(23), entry("db_curl", 20, 10)), ...session(ago(16), entry("db_curl", 20, 10)) };
  test("dropped: a regular accessory gone quiet is one; a main lift or a recent one isn't", () => {
    scene({ sessions: curlWeeks, settings: dbGear }, () => eq(droppedLifts(today).map(d => [d.id, d.n, d.gap]), [["db_curl", 3, 16]]));
    scene({ sessions: { ...curlWeeks, ...session(ago(3), entry("db_curl", 20, 10)) }, settings: dbGear }, () => eq(droppedLifts(today), []));
    scene({ sessions: { ...session(ago(30), entry("db_row", 20, 10)), ...session(ago(23), entry("db_row", 20, 10)), ...session(ago(16), entry("db_row", 20, 10)) }, settings: dbGear }, () => eq(droppedLifts(today), []));
    scene({ sessions: curlWeeks, settings: { ...dbGear, prefs: { skip: { db_curl: { k: "cycle", since: ago(1) } } } } }, () => eq(droppedLifts(today), []));
  });
  test("dropped: the balanced session brings it back, so the coach doesn't ask", () => scene({ sessions: curlWeeks, settings: dbGear }, () => {
    const b = buildSession(today); ok(b.items.some(x => x.ex === "db_curl"), b.items.map(x => x.ex).join()); ok(b.why.some(w => w.includes("not done in 16 days")), "why line");
    ok(b.items.length <= 7, "3 main + core + 2 accessories + joint care at most");
    ok(!coach(today).msgs.some(m => m.id === "dropped:db_curl"), "asked anyway");
  }));
  test("dropped: with a routine, the coach asks on a lifting day and says nothing was stalled", () => {
    const settings = { unit: "lb", equip: dbGear.equip }, routines = { a: { id: "a", name: "A", items: [{ ex: "goblet", sets: 3, r: 8 }] } };
    scene({ sessions: curlWeeks, settings, routines }, () => {
      const m = coach(today).msgs; ok(m.some(x => x.id === "dropped:db_curl" && x.t.includes("Add to today")), "no ask"); ok(!m.some(x => x.t.includes("hasn't moved")), "called a stall");
    });
    scene({ sessions: { ...curlWeeks, ...session(today, entry("db_curl", 20, 10)) }, settings, routines }, () => ok(!coach(today).msgs.some(x => x.id === "dropped:db_curl"), "asked though it's in today's session"));
  });
  test("stall: one flat session in three weeks is too little to call", () => eq(stalled({ ...session(ago(40), entry("bb_row", 50, 8)), ...session(ago(33), entry("bb_row", 50, 8)), ...session(ago(26), entry("bb_row", 50, 8)), ...session(ago(15), entry("bb_row", 50, 8)) }), false));
  test("balanced: accessories for a muscle take turns", () => {
    const s = { ...session(ago(20), entry("tri_oh", 20, 10)), ...session(ago(12), entry("skull", 20, 10)) };
    scene({ sessions: s, settings: { ...dbGear, prefs: { fav: ["tri_oh", "skull"] } } }, () => ok(!buildSession(today).items.some(x => x.ex === "skull"), "most recent one picked again"));
  });
  // What more gear would unlock
  const homeGear = { unit: "lb", equip: { have: ["barbell", "plates", "ezbar", "dumbbells", "pullupBar", "bands"], max: { barbell: 150 } } };
  test("unlock: a rack opens back squat and inverted rows; bench press needs a bench too", () => scene({ settings: homeGear }, () => {
    const u = gearUnlocks(today), rack = u.find(x => x.k === "rack");
    ok(rack.alone.includes("squat") && rack.alone.includes("inv_row"), rack.alone.join()); ok(!rack.alone.includes("bench"), "bench alone");
    ok(rack.pairs.some(([o, ids]) => o === "bench" && ids.includes("bench")), "with a bench");
    ok(!u.some(x => x.alone.some(canDo)), "nothing you can already do");
  }));
  test("unlock: never-list exercises don't count, and a movement with no way to train it ranks gear first", () => {
    scene({ settings: { ...homeGear, prefs: { skip: { squat: { k: "never", since: ago(5) } } } } }, () => ok(!gearUnlocks(today).find(x => x.k === "rack").alone.includes("squat")));
    scene({ settings: { unit: "lb", equip: { have: ["barbell", "plates", "dumbbells"] } } }, () => {
      const u = gearUnlocks(today); ok(u[0].moves.includes("vpull"), `${u[0].k}: ${u[0].moves}`);
      ok(renderUnlocks().includes("Your first pull-ups exercise"), "copy");
    });
  });
  test("unlock: a lift a level behind puts the gear that opens its movement first", () => {
    const base = { ...homeGear, stdSex: "m", equip: { have: ["barbell", "plates", "dumbbells", "pullupBar"], max: { barbell: 300, dumbbells: 100 } } };
    const sessions = { ...session(ago(3), entry("deadlift", 300, 5), entry("bb_row", 185, 8), entry("pullup", 0, 12), entry("front_squat", 225, 5)), ...session(ago(2), entry("db_bench", 25, 8), entry("ohp", 115, 5)) };
    scene({ sessions, settings: base, health: { [ago(1)]: { weightLb: 160 } } }, () => {
      const lagged = strengthLevels(today).groups.filter(g => g.lag).map(g => g.k);
      ok(lagged.includes("press"), "fixture: press should lag, got " + lagged.join());
      ok(["bench", "dipBars"].includes(gearUnlocks(today)[0].k), gearUnlocks(today)[0].k);
    });
  });
  // One exercise list
  test("list: search by name, muscle or movement; a muscle filter keeps exercises that work it, most direct first", () => scene({ settings: dbGear }, () => {
    S.exq.lib = "curl"; S.exm.lib = null; let h = exListBody("lib"); ok(h.includes("Hammer curl") && !h.includes("Deadlift"), "name");
    S.exq.lib = "joint care"; h = exListBody("lib"); ok(h.includes("Wall sit") && !h.includes("Hammer curl"), "movement");
    S.exq.lib = ""; S.exm.lib = "biceps"; h = exListBody("lib"); ok(h.indexOf("Barbell curl") < h.indexOf("Barbell row") && !h.includes("Deadlift"), "muscle");
    ok(h.includes('data-act="help"') && !h.includes('data-act="add"'), "Setup rows open the exercise sheet");
    S.exq.add = "plank"; S.exm.add = null; ok(exListBody("add").includes('data-act="add"'), "Add rows add");
    S.exq.lib = S.exq.add = ""; S.exm.lib = null;
  }));
  test("list: typing in Add exercise narrows the rows and keeps the search box", () => scene({ settings: dbGear }, () => {
    const saved = S.day; S.day = today;
    try {
      openAdd(); const inp = $("#sheet [data-exsearch]"); ok(inp && document.activeElement === inp, "focused");
      inp.value = "wall"; inp.dispatchEvent(new Event("input", { bubbles: true }));
      ok($("#sheet [data-exsearch]") === inp, "same input"); const rows = [...document.querySelectorAll("#sheet .exrow")].map(b => b.dataset.id); eq(rows, ["wall_sit"]);
      document.querySelector('#sheet [data-act=exm][data-m="chest"]').click(); ok($("#sheet .exl-body").textContent.includes("No match"), "wall sit doesn't train chest");
    } finally { closeSheet(true); S.day = saved; S.exq.add = ""; S.exm.add = null; }
  }));
  // Joint care, tendon-friendly options, range tips, rest-day mobility
  const noted = (txt, extra = {}) => ({ [today]: { date: today, entries: [], note: txt, issues: parseNote(txt) }, ...extra });
  test("care: a balanced session ends with one joint-care exercise for a joint it loads", () => scene({ settings: dbGear }, () => {
    const b = buildSession(today), care = b.items.filter(x => x.care);
    eq(care.length, 1); ok(isCare(care[0].ex), care[0].ex); ok(canDo(care[0].ex), "gear"); eq(b.items[b.items.length - 1].care, true, "last");
    const j = Object.keys(CARE).find(k => CARE[k].includes(care[0].ex));
    ok(b.items.some(x => !x.care && (JOINT[j]?.[x.ex] || 0) > 0), `nothing today loads the ${j}`);
    ok(b.why.some(w => w.includes("joint care")), "why line");
  }));
  test("care: off in settings, none added", () => scene({ settings: { ...dbGear, jointCare: false } }, () => ok(!buildSession(today).items.some(x => x.care))));
  test("care: a noted elbow gets elbow care; a sharp one gets rest instead", () => {
    scene({ sessions: noted("elbow hurts a bit"), settings: dbGear }, () => {
      const b = buildSession(today), c = b.items.find(x => x.care); ok(c && CARE.elbow.includes(c.ex), c?.ex); ok(b.why.some(w => w.includes("which you noted")), "why");
    });
    scene({ sessions: noted("sharp pain in my elbow"), settings: dbGear }, () => { const c = buildSession(today).items.find(x => x.care); ok(!c || !CARE.elbow.includes(c.ex), c?.ex); });
  });
  test("care: takes turns between joints", () => {
    const first = scene({ settings: dbGear }, () => buildSession(today).items.find(x => x.care).ex);
    const next = scene({ sessions: session(ago(1), entry(first, 10, 15, "solid", 2)), settings: dbGear }, () => buildSession(today).items.find(x => x.care)?.ex);
    ok(next && next !== first, `${first} twice`);
  });
  test("care: gap accessories and swaps never pick a joint-care exercise", () => scene({ settings: dbGear }, () => {
    ok(buildSession(today).items.filter(x => !x.care).every(x => exById(x.ex).pattern !== "care"));
    ok(!similarEx("goblet", today).some(e => e.pattern === "care"), "similar");
  }));
  test("care: routines get it too, without counting as an adjustment", () => {
    const routines = { a: { id: "a", name: "A", items: [{ ex: "db_bench", sets: 3, r: 8 }, { ex: "db_row", sets: 3, r: 8 }] } };
    scene({ settings: { unit: "lb", equip: dbGear.equip }, routines }, () => {
      const a = adaptRoutine(routines.a, today); ok(a.items.some(x => x.care), "added"); ok(a.careLine, "line"); ok(!a.changes.some(c => /joint care/.test(c)), "counted as a change");
    });
  });
  test("tendon: a sore elbow offers a slow version and an elbow-care swap", () => scene({ sessions: noted("elbow hurts a bit", { [ago(0)]: { date: today, entries: [entry("skull", 30, 10, null)], issues: parseNote("elbow hurts a bit") } }), settings: dbGear }, () => {
    S.sessions[today].entries[0].sets.forEach(x => x.done = false);
    const adv = exerciseAdvice("skull", today, adviceCtx(today)); eq(adv.tendon?.j, "elbow");
    const h = renderEntry(S.sessions[today].entries[0], 0, today, S.sessions[today].entries, adviceCtx(today), true);
    ok(h.includes('data-act="slow"'), "slow"); ok(CARE.elbow.some(id => h.includes(`data-id="${id}"`)), "care swap");
    ok(!exerciseAdvice("skull", today, { ...adviceCtx(today), issues: parseNote("swollen elbow") }).tendon, "not for sharp or swollen");
  }));
  test("tendon: slow sessions are lighter and don't reset progression", () => {
    scene({ settings: bigGear }, () => { eq(slowWeight("deadlift", 100), 70, "rounded down to its 10 lb step"); eq(slowWeight("bb_curl", 40), 30); eq(slowWeight("pushup", 0), 0); });
    const sessions = { ...session(ago(5), { ...entry("skull", 40, 10), rLo: 8, rHi: 12 }), ...session(ago(2), { ...entry("skull", 30, 10), slow: { w: [40, 40, 40] } }) };
    scene({ sessions, settings: bigGear }, () => eq(progression("skull", today).last.day, ago(5)));
  });
  test("range: a tip shows when the note says a joint it needs is stiff", () => {
    scene({ sessions: noted("ankles stiff"), settings: dbGear }, () => { ok(rangeTip("goblet", adviceCtx(today))); ok(!rangeTip("db_bench", adviceCtx(today))); });
    scene({ settings: dbGear }, () => ok(!rangeTip("goblet", adviceCtx(today))));
    scene({ settings: dbGear }, () => { openHelp("goblet"); ok($("#help").textContent.includes("If range limits you")); closeHelp(); });
  });
  test("mobility: a noted joint's moves go first; gear-only moves need the gear", () => {
    scene({ sessions: noted("shoulder a bit achy"), settings: dbGear }, () => ok(mobilityFor(today)[0][3].includes("shoulder"), mobilityFor(today)[0][0]));
    scene({ settings: { unit: "lb", equip: { have: ["dumbbells"] } } }, () => ok(!mobilityFor(today, 99).some(m => m[0] === "Dead hang")));
    scene({ sessions: noted("knee is swollen"), settings: dbGear }, () => ok(!mobilityFor(today, 99).some(m => m[3].includes("knee"))));
    scene({ settings: dbGear }, () => ok(mobilityFold(today).includes("10 minutes of mobility")));
  });
  test("balanced: accessories don't repeat a main slot's movement", () => scene({ settings: dbGear }, () => {
    const b = buildSession(today), mainSubs = b.items.slice(0, 3).map(x => Object.keys(SLOT_SUBS).find(k => SLOT_SUBS[k][1].includes(x.ex)));
    for (const x of b.items.slice(3)) ok(!mainSubs.some(k => SLOT_SUBS[k][1].includes(x.ex)), `${x.ex} repeats a main movement`);
  }));
  test("balanced: the planner uses it, and Start's adapt adds no routine top-ups", () => scene({ settings: dbGear }, () => {
    const p = planDay(today); eq(p.kind, "lift"); ok(p.routine.auto, "built"); ok(p.title.startsWith("Full body"), p.title);
    const a = adaptRoutine(p.routine, today); ok(!a.changes.some(c => c.startsWith("+ ")), "no top-ups");
    ok(forecast(today, 4).length === 4);
  }));

  // Lifting two days running: catch-up only, and only for muscles yesterday left alone
  const oldLifts = Object.assign({}, ...[20, 22, 24, 26, 28, 30].map(n => session(ago(n), entry("goblet", 30, 8))));
  const lowerUpper = { lower: { id: "lower", name: "Lower", items: [{ ex: "goblet", sets: 3, r: 8 }, { ex: "rdl", sets: 3, r: 8 }] },
    upper: { id: "upper", name: "Upper", items: [{ ex: "db_bench", sets: 3, r: 8 }, { ex: "db_row", sets: 3, r: 8 }, { ex: "db_ohp", sets: 3, r: 8 }] } };
  const rGear = { ...dbGear, week: { lifts: 3, cardio: 0, cardioMin: 0 } };
  const lowerY = session(ago(1), entry("goblet", 30, 8), entry("rdl", 40, 8));
  test("b2b: behind on the week, the day after Lower is Upper", () => scene({ sessions: { ...oldLifts, ...lowerY }, routines: lowerUpper, settings: rGear }, () => {
    const p = planDay(today); eq(p.kind, "lift"); eq(p.routine.id, "upper"); ok(p.b2b, "flagged"); ok(p.why.some(w => w.includes("2 lifts short")), p.why.join(" | "));
    ok(!p.alts.some(r => r.id === "lower"), "offered Lower again");
  }));
  test("b2b: on pace for the week, lifting days stay apart", () => scene({ sessions: { ...oldLifts, ...lowerY, ...session(ago(3), entry("db_bench", 40, 8)) }, routines: lowerUpper, settings: rGear }, () => {
    const p = planDay(today); ok(p.kind !== "lift", p.kind); ok(p.why.some(w => w.includes("on pace")), p.why.join(" | "));
  }));
  test("b2b: never a third day running", () => scene({ sessions: { ...oldLifts, ...lowerY, ...session(ago(2), entry("db_bench", 40, 8)) }, routines: lowerUpper, settings: { ...rGear, week: { lifts: 5, cardio: 0, cardioMin: 0 } } }, () => {
    ok(planDay(today).kind !== "lift");
  }));
  test("b2b: not for newcomers, or when recovery is down", () => {
    scene({ sessions: lowerY, routines: lowerUpper, settings: rGear }, () => ok(planDay(today).kind !== "lift", "newcomer"));
    scene({ sessions: { ...oldLifts, ...lowerY }, routines: lowerUpper, settings: rGear, health: { [today]: { readiness: 40 } } }, () => ok(planDay(today).kind !== "lift", "low readiness"));
  });
  test("b2b: with only full-body routines, no lift", () => scene({ sessions: { ...oldLifts, ...lowerY }, routines: { full: { id: "full", name: "Full", items: [{ ex: "goblet", sets: 3, r: 8 }, { ex: "db_bench", sets: 3, r: 8 }] } }, settings: rGear }, () => {
    const p = planDay(today); ok(p.kind !== "lift", p.kind); ok(p.why.some(w => w.includes("quads")), p.why.join(" | "));
  }));
  test("b2b: balanced mode builds a split that rests yesterday's muscles", () => scene({ sessions: { ...oldLifts, ...lowerY }, settings: dbGear }, () => {
    const p = planDay(today); eq(p.kind, "lift");
    ok(p.routine.name.startsWith("Split"), p.routine.name);
    for (const it of p.routine.items) eq(hitsWorked(it.ex, workedYesterday(today)), [], it.ex);
    const b = buildSession(today); eq(b.items.map(x => x.ex), p.routine.items.map(x => x.ex), "Start builds the same session");
  }));
  test("b2b: balanced mode after a full-body day stays off lifting", () => scene({ sessions: { ...oldLifts, ...session(ago(1), entry("split_squat", 30, 8), entry("db_bench", 40, 8), entry("db_row", 40, 8)) }, settings: dbGear }, () => {
    ok(planDay(today).kind !== "lift");
  }));
  test("b2b: the coach warns only about muscles worked yesterday", () => {
    scene({ sessions: { ...oldLifts, ...lowerY, ...session(today, entry("db_bench", 40, 8)) }, routines: lowerUpper, settings: rGear }, () => ok(!coach(today).msgs.some(m => m.t.includes("hard yesterday")), "warned about bench"));
    scene({ sessions: { ...oldLifts, ...lowerY, ...session(today, entry("goblet", 30, 8)) }, routines: lowerUpper, settings: rGear }, () => {
      const m = coach(today).msgs.find(m => m.t.includes("hard yesterday")); ok(m && m.t.includes("quads"), "no warning");
    });
  });
  // A light lift yesterday (no muscle at 3 sets) leaves nothing to name: no blank muscle lists, and nothing blamed on it
  const lightY = session(ago(1), entry("db_curl", 20, 10, "solid", 2));
  test("b2b: a light lift yesterday leaves no blank muscle list", () => scene({ sessions: { ...oldLifts, ...lightY }, routines: lowerUpper, settings: rGear }, () => {
    const p = planDay(today); ok(p.why.every(w => !/ {2}|\(\)/.test(w)), p.why.join(" | "));
  }));
  test("b2b: a short balanced session isn't blamed on a light day yesterday", () => scene({ sessions: { ...oldLifts, ...lightY },
    settings: { ...dbGear, prefs: { skip: { "move:squat": { k: "never" }, "move:hinge": { k: "never" }, "move:hpress": { k: "never" }, "move:vpress": { k: "never" } } } } }, () => {
    const p = planDay(today); ok(!p.why.some(w => w.includes("again before")), p.why.join(" | ")); ok(p.why.every(w => !/ {2}|\(\)/.test(w)), p.why.join(" | "));
  }));
  test("b2b: lifting on a third day running gets a warning, even for fresh muscles", () => scene({
    sessions: { ...oldLifts, ...lowerY, ...session(ago(2), entry("db_bench", 40, 8)), ...session(today, entry("db_row", 40, 8)) }, routines: lowerUpper, settings: { ...rGear, week: { lifts: 5, cardio: 0, cardioMin: 0 } } }, () => {
    ok(coach(today).msgs.some(m => m.t.includes("day off lifting") && m.t.includes("third")), "no warning");
  }));
  // Two light chest days running: no single day is "hard", but a third would be three in a row
  const chest2 = { ...oldLifts, ...session(ago(2), entry("db_bench", 40, 8)), ...session(ago(1), entry("pushup", 0, 12, "solid", 2)) };
  const fullR = { full: { id: "full", name: "Full", items: [{ ex: "goblet", sets: 3, r: 8 }, { ex: "db_bench", sets: 3, r: 8 }, { ex: "db_row", sets: 3, r: 8 }] } };
  const threeInRow = c => c.msgs.some(m => m.t.includes("three days in a row"));
  test("streak: starting a routine leaves out a muscle trained the last two days", () => scene({ sessions: chest2, routines: fullR, settings: dbGear }, () => {
    const a = adaptRoutine(S.routines.full, today);
    eq(a.items.filter(x => (exById(x.ex).muscles.chest || 0) >= 1).map(x => x.ex), []); ok(a.items.some(x => x.ex === "goblet") && a.items.some(x => x.ex === "db_row"), "kept the rest");
    ok(a.changes.some(c => c.includes("Left out") && c.includes("last two days")), a.changes.join(" | "));
  }));
  test("streak: a routine it would gut stays whole", () => scene({ sessions: chest2, routines: { p: { id: "p", name: "Push", items: [{ ex: "db_bench", sets: 3, r: 8 }, { ex: "db_fly", sets: 2, r: 10 }, { ex: "goblet", sets: 2, r: 8 }] } }, settings: dbGear }, () => {
    const a = adaptRoutine(S.routines.p, today); ok(["db_bench", "db_fly", "goblet"].every(id => a.items.some(x => x.ex === id)), a.items.map(x => x.ex).join());
  }));
  test("streak: the coach never warns about the session it built or adapted", () => {
    const items = scene({ sessions: chest2, routines: fullR, settings: dbGear }, () => [buildSession(today).items, adaptRoutine(S.routines.full, today).items]);
    for (const its of items) {
      ok(!its.some(x => (exById(x.ex).muscles.chest || 0) >= 1), its.map(x => x.ex).join());
      scene({ sessions: { ...chest2, ...session(today, ...its.map(x => entry(x.ex, 20, x.r, "solid", x.sets))) }, routines: fullR, settings: dbGear }, () => ok(!threeInRow(coach(today)), "warned about its own suggestion"));
    }
  });
  test("streak: pressing anyway still gets the warning, and the add list cautions", () => {
    scene({ sessions: { ...chest2, ...session(today, entry("db_bench", 40, 8)) }, routines: fullR, settings: dbGear }, () => ok(threeInRow(coach(today)), "no warning"));
    scene({ sessions: chest2, settings: dbGear }, () => { const v = exerciseAdvice("db_bench", today, adviceCtx(today)); ok(v.lvl >= 1 && v.reasons.some(r => r.includes("last two days")), v.reasons.join()); });
  });
  test("b2b: Something else ranks yesterday's routine last, never Best fit", () => scene({ sessions: { ...oldLifts, ...lowerY }, routines: lowerUpper, settings: rGear }, () => {
    const rs = coach(today).routineScores; eq(rs[0].r.id, "upper"); eq(rs[rs.length - 1].r.id, "lower"); ok(rs[rs.length - 1].again.length, "not flagged");
  }));
  test("sore: an emptied session names the sore muscles, not an empty joint list", () => scene({
    sessions: { ...oldLifts, [today]: { date: today, entries: [], issues: ["chest", "lats", "upperBack", "quads", "glutes", "hamstrings", "frontDelt", "abs", "obliques", "biceps", "triceps", "calves", "sideDelt", "rearDelt"].map(m => ({ k: "sore:" + m, sev: 1 })) } }, settings: dbGear }, () => {
    const p = planDay(today); ok(p.why.every(w => !w.includes("()")), p.why.join(" | "));
    if (p.kind !== "lift") ok(p.why.some(w => w.includes("sore ")), p.why.join(" | "));
  }));
  test("balanced: a slot lost to the skip list doesn't make a sore note a Split", () => scene({
    sessions: { ...oldLifts, [today]: { date: today, entries: [], issues: [{ k: "sore:calves", sev: 1 }] } }, settings: { ...dbGear, prefs: { skip: { "move:hpress": { k: "never" }, "move:vpress": { k: "never" } } } } }, () => {
    const b = buildSession(today); ok(b.name.startsWith("Full body"), b.name);
  }));

  test("sore: a noted sore muscle is left out of the balanced session", () => scene({ sessions: { ...oldLifts, [today]: { date: today, entries: [], issues: [{ k: "sore:hamstrings", sev: 1 }] } }, settings: dbGear }, () => {
    const b = buildSession(today);
    ok(!b.items.some(it => (exById(it.ex).muscles.hamstrings || 0) >= .75), b.items.map(x => x.ex).join());
    ok(b.items.some(it => subOf(it.ex) === "squat"), "lower slot should fall to a squat");
  }));
  test("sore: the why line names sore muscles apart from yesterday's", () => scene({
    sessions: { ...oldLifts, ...session(ago(1), entry("hip_thrust", 60, 8)), [today]: { date: today, entries: [], issues: [{ k: "sore:quads", sev: 1 }] } }, settings: dbGear }, () => {
    const b = buildSession(today); ok(!b.slots.some(k => ["squat", "hinge"].includes(k)), b.slots.join());
    ok(b.why.some(w => w.includes("glutes yesterday") && w.includes("sore quads")), b.why.join(" | "));
  }));
  test("sore: with legs sore and legs worked yesterday, the lower slot is rested and says why", () => scene({
    sessions: { ...oldLifts, ...session(ago(1), entry("split_squat", 30, 8)), [today]: { date: today, entries: [], issues: [{ k: "sore:hamstrings", sev: 1 }] } }, settings: dbGear }, () => {
    const b = buildSession(today); ok(!b.slots.some(k => ["squat", "hinge"].includes(k)), b.slots.join());
    ok(b.why.some(w => w.startsWith("squat and hinge: rested today")), b.why.join(" | "));
  }));
  test("light day: after a full-body day, lifting anyway is named for what it is", () => scene({ sessions: { ...oldLifts, ...session(ago(1), entry("split_squat", 30, 8), entry("rdl", 40, 8), entry("db_bench", 40, 8), entry("db_ohp", 30, 8), entry("db_row", 40, 8)) }, settings: dbGear }, () => {
    const b = buildSession(today); eq(b.slots, []);
    ok(b.items.length ? b.name.startsWith("Light day") : b.name === "Balanced session", b.name);
  }));

  test("lift anyway: Something else shows what the balanced session would be", () => scene({ sessions: { ...oldLifts, ...lowerY }, routines: lowerUpper, settings: { ...rGear, week: { lifts: 3, cardio: 3, cardioMin: 90 } } }, () => {
    const d = S.day; S.day = today;
    try {
      openElse(); const t = $("#sheet [data-id=auto]")?.textContent || $("#sheet").textContent; closeSheet();
      ok(/Split: |Light day|Nothing fits today/.test(t), t.slice(0, 200)); ok(!/Goblet squat|Romanian deadlift/.test(t), "offers yesterday's lower body: " + t);
    } finally { S.day = d; }
  }));

  // Exercise preferences: your order, three levels of skipping, block and stall offers
  const withPrefs = (prefs, extra = {}) => ({ ...dbGear, week: { lifts: 3, cardio: 3, mode: "auto" }, prefs, ...extra });
  const pressOf = b => b.items.find(x => ["hpress", "vpress"].includes(subOf(x.ex)));
  test("prefs: your order wins over how often you've done it", () => scene({
    sessions: session(ago(3), entry("db_ohp", 30, 8)), settings: withPrefs({ order: { vpress: ["pike_pushup", "db_ohp"] } }) }, () => {
    eq(ranked("vpress")[0], "pike_pushup"); eq(ranked("vpress")[1], "db_ohp");
  }));
  test("prefs: without an order, the most used comes first", () => scene({ sessions: session(ago(3), entry("db_ohp", 30, 8)), settings: withPrefs({}) }, () => eq(ranked("vpress")[0], "db_ohp")));
  test("prefs: reorder saves the whole list and moves one place", () => scene({ settings: withPrefs({}) }, () => {
    const p = { order: {} }; reorder(p, "vpress", "pike_pushup"); eq(p.order.vpress[0], "pike_pushup");
    reorder(p, "vpress", "pike_pushup", 1); eq(p.order.vpress[1], "pike_pushup"); eq(p.order.vpress.length, SLOT_SUBS.vpress[1].length);
  }));
  test("prefs: a skipped exercise isn't picked; the next in your order is", () => scene({
    sessions: session(ago(10), entry("db_bench", 30, 8)), settings: withPrefs({ skip: { db_bench: { k: "cycle", since: ago(1) } } }) }, () => {
    const b = buildSession(today), pr = pressOf(b); ok(pr, "a press"); ok(pr.ex !== "db_bench", "skipped one picked");
  }));
  test("prefs: skipping a whole movement leaves the slot to its partner, and says so", () => scene({ settings: withPrefs({ skip: { "move:vpress": { k: "never", since: ago(30) } } }) }, () => {
    for (let i = 0; i < 3; i++) { const b = buildSession(today); eq(subOf(pressOf(b).ex), "hpress"); ok(b.why.some(w => w.includes("overhead pressing")), "why line"); }
    ok(!buildSession(today).items.some(x => SLOT_SUBS.vpress[1].includes(x.ex)), "no overhead as accessory");
  }));
  test("prefs: never-list exercises aren't offered as swaps or suggestions", () => scene({ settings: withPrefs({ skip: { db_row: { k: "never", since: ago(5) } } }) }, () => {
    ok(!similarEx("inv_row", today).some(e => e.id === "db_row")); ok(!coach(today).exSuggest.some(e => e.id === "db_row"));
  }));
  test("prefs: a routine's skipped item becomes your next choice in that movement", () => scene({
    routines: { r: { id: "r", name: "R", items: [{ ex: "db_ohp", sets: 3, r: 8, rHi: 12, w: 30 }] } },
    settings: withPrefs({ order: { vpress: ["db_ohp", "pike_pushup"] }, skip: { db_ohp: { k: "never", since: ago(5) } } }, { week: { lifts: 3 } }) }, () => {
    const a = adaptRoutine(S.routines.r, today); eq(a.items[0].ex, "pike_pushup"); ok(a.changes[0].includes("never list"), a.changes[0]); eq(a.items[0].w, 0);
  }));
  test("prefs: a this-cycle skip comes up for review after the next deload, not before", () => scene({ settings: withPrefs({}) }, () => {
    const sk = { k: "cycle", since: ago(20) };
    eq(cycleDue(sk, today), false);
    S.settings.deloads = [{ start: ago(25), end: ago(19) }]; eq(cycleDue(sk, today), false, "deload before the skip");
    S.settings.deloads.push({ start: ago(9), end: ago(3) }); eq(cycleDue(sk, today), true);
    eq(cycleDue({ k: "never", since: ago(400) }, today), false, "never stays");
    eq(cycleDue({ k: "cycle", since: ago(CYCLE_FALLBACK) }, today), true, "fallback");
  }));
  test("prefs: the coach asks about a due skip, with three answers", () => scene({
    settings: withPrefs({ skip: { db_ohp: { k: "cycle", since: ago(20) } } }, { deloads: [{ start: ago(9), end: ago(3) }] }) }, () => {
    const m = coach(today).msgs.find(x => x.t.includes("aside")); ok(m, "message"); ok(m.t.includes('data-act="unskip"') && m.t.includes('data-k="never"') && m.t.includes('data-k="cycle"'));
  }));
  test("prefs: new block offers other lifts for movements you've trained, once", () => {
    const sessions = { ...session(ago(12), entry("db_ohp", 30, 8)), ...session(ago(20), entry("db_row", 40, 8)) };
    const st = (block) => ({ sessions, settings: withPrefs({ block }, { deloads: [{ start: ago(9), end: ago(3) }] }) });
    scene(st(null), () => { const rows = blockOffers(today); ok(rows.some(r => r.sub === "vpress" && r.cur === "db_ohp" && r.alts.length), JSON.stringify(rows)); ok(!rows.some(r => r.sub === "squat"), "untrained");
      ok(coach(today).msgs.some(m => m.t.includes("New block"))); });
    scene(st(ago(3)), () => ok(!coach(today).msgs.some(m => m.t.includes("New block")), "answered"));
  });
  test("prefs: a stalled lift offers your next choice", () => scene({
    sessions: { ...session(ago(25), entry("pullup", 0, 8)), ...session(ago(22), entry("pullup", 0, 8)), ...session(ago(5), entry("pullup", 0, 8)), ...session(ago(1), entry("pullup", 0, 8)) },
    settings: withPrefs({ order: { vpull: ["pullup", "chinup"] } }) }, () => {
    const m = coach(today).msgs.find(x => x.t.includes("hasn't moved")); ok(m && m.t.includes('data-to="chinup"'), m?.t);
  }));
  test("prefs: a swap into another movement moves the session's turn with it", () => scene({
    sessions: { [S.day]: { date: S.day, slots: ["squat", "vpress", "hpull"], entries: [{ id: "a", ex: "db_ohp", sets: [{ w: 30, r: 8, done: false }] }] } }, settings: withPrefs({}) }, () => {
    const [r0, s0] = [render, saveDay]; render = saveDay = () => {};
    try { swapEntry(0, "db_bench"); } finally { render = r0; saveDay = s0; }
    eq(S.sessions[S.day].slots, ["squat", "hpress", "hpull"]); eq(S.sessions[S.day].entries[0].ex, "db_bench");
  }));

  test("plan swaps: the plan card lists the exercises, each with a swap", () => scene({ settings: withPrefs({}, { tipsSeen: ["plan", "swap"] }) }, () => {
    S.day = today; const box = document.createElement("div"); box.innerHTML = renderToday();
    const rows = box.querySelectorAll(".pxrow [data-act=swapsheet][data-pre]"); ok(rows.length >= 3, "rows " + rows.length);
  }));
  test("plan swaps: a one-off swap changes the plan and Start, and moves the movement's turn", () => scene({ settings: withPrefs({}) }, () => {
    const p = buildSession(today), oh = p.items.find(x => subOf(x.ex) === "vpress") || p.items.find(x => subOf(x.ex) === "hpress");
    const other = oh && subOf(oh.ex) === "vpress" ? "db_bench" : "db_ohp";
    S.sessions[today] = { date: today, entries: [], pre: { [oh.ex]: other } };
    const it = applyPre(p.items, today); eq(it.find(x => x.from === oh.ex).ex, other); eq(it.find(x => x.from === oh.ex).w, 0);
    const sl = slotsAfter(p.slots, it); ok(sl.includes(subOf(other)) && !sl.includes(subOf(oh.ex)), JSON.stringify(sl));
    eq(applyPre(p.items, ago(1)).some(x => x.from), false, "only that day");
  }));
  test("plan swaps: the swap sheet works on a planned exercise", () => scene({ settings: withPrefs({}) }, () => {
    S.day = today; openSwap({ pre: "db_ohp", orig: "db_ohp", rid: "auto" });
    const sh = document.getElementById("sheet"); ok(sh.querySelector('[data-act=swap][data-pre="db_ohp"]'), "today button"); ok(sh.querySelector('[data-act=skipex][data-k=never][data-pre]'), "never button");
    sh.innerHTML = "";
  }));
  test("sources: the variety note has its references", () => { ok(SOURCES.variety.refs.length >= 2); ok(TIPS.swap); });

  // Tape measurements
  const bulkWeights = perWk => Object.fromEntries(Array.from({ length: 15 }, (_, i) => [ago(42 - i * 3), { weightLb: +(150 + perWk * (i * 3) / 7).toFixed(2) }]));
  const tapes = rows => Object.fromEntries(rows.map(([d, t]) => [ago(d), t]));
  test("tape: Navy estimate, men's and women's", () => {
    near(navyFat({ waist: 32, neck: 15 }, 70, "m"), 13.4); near(navyFat({ waist: 30, neck: 13, hips: 40 }, 65, "f"), 31.1);
    eq(navyFat({ waist: 32, neck: 15 }, null, "m"), null); eq(navyFat({ waist: 32, neck: 15 }, 70, null), null); eq(navyFat({ waist: 30, neck: 13 }, 65, "f"), null);
  });
  test("tape: height parses feet and inches, inches, or cm", () => {
    eq(parseHeight("5'10", "lb"), 70); eq(parseHeight(`5' 10"`, "lb"), 70); eq(parseHeight("5 10", "lb"), 70); eq(parseHeight("70", "lb"), 70); eq(parseHeight("6'", "lb"), 72);
    near(parseHeight("178", "kg"), 70.08); eq(parseHeight("", "lb"), null); ok(isNaN(parseHeight("tall", "lb")));
  });
  test("tape: a trend needs 3 measurements over 3 weeks", () => {
    scene({ tape: tapes([[14, { waist: 32 }], [0, { waist: 33 }]]) }, () => eq(tapeTrend("waist", today).perMo, undefined));
    scene({ tape: tapes([[28, { waist: 32 }], [14, { waist: 32.25 }], [0, { waist: 32.5 }]]) }, () => near(tapeTrend("waist", today).perMo, .54));
  });
  test("tape: weight on target but the waist climbing → trim 100", () => scene({ health: bulkWeights(.4), settings: { unit: "lb", nutrition: { goal: "bulk" } },
    tape: tapes([[28, { waist: 32 }], [14, { waist: 32.3 }], [0, { waist: 32.6 }]]) }, () => {
    const F = fuel(today); eq(F.status, "waist"); eq(F.nudge, { delta: -100 });
    ok(coach(today).msgs.some(m => m.t.includes("waist is up")), "coach message");
  }));
  test("tape: a flat waist leaves the plan alone", () => scene({ health: bulkWeights(.4), settings: { unit: "lb", nutrition: { goal: "bulk" } },
    tape: tapes([[28, { waist: 32 }], [14, { waist: 32.1 }], [0, { waist: 32 }]]) }, () => { const F = fuel(today); eq(F.status, "ok"); eq(F.nudge, null); }));
  test("tape: slow weight gain with a climbing waist adds no food", () => scene({ health: bulkWeights(0), settings: { unit: "lb", nutrition: { goal: "bulk" } },
    tape: tapes([[28, { waist: 32 }], [14, { waist: 32.3 }], [0, { waist: 32.6 }]]) }, () => { const F = fuel(today); eq(F.status, "low"); eq(F.nudge, null); ok(F.waistHold); }));
  test("tape: flat waist with bigger arms reads as muscle", () => scene({ tape: tapes([[28, { waist: 32, arm: 13 }], [0, { waist: 32.1, arm: 13.5 }]]) }, () => {
    const r = tapeRead(today); eq(r.pill, "Mostly muscle"); ok(r.t.includes("upper arm +0.5"), r.t);
  }));
  test("tape: a reminder 2 weeks after the last measurement, not before", () => {
    scene({ tape: tapes([[14, { waist: 32 }]]) }, () => ok(coach(today).msgs.some(m => m.id === "tape")));
    scene({ tape: tapes([[13, { waist: 32 }]]) }, () => ok(!coach(today).msgs.some(m => m.id === "tape")));
    scene({}, () => ok(!coach(today).msgs.some(m => m.id === "tape"), "never measured: no nag"));
  });
  test("tape: Body shows the measurements, waist chart and tape body fat", () => scene({ health: bulkWeights(.4), settings: { unit: "lb", heightIn: 70, stdSex: "m" },
    tape: tapes([[28, { waist: 32, neck: 15, arm: 13 }], [0, { waist: 32, neck: 15, arm: 13.5 }]]) }, () => {
    const box = document.createElement("div"); box.innerHTML = renderBody();
    ok(box.querySelector("#chart-waist") && box.querySelector("#chart-navy"), "charts"); ok(box.textContent.includes("Body fat · tape"), "tape stat");
    ok(SOURCES.tape.refs.length >= 2);
  }));
  test("tape: the sheet asks for hips only with women's standards, and shows last time's numbers", () => {
    scene({ settings: { unit: "lb", stdSex: "m" }, tape: tapes([[14, { waist: 32 }]]) }, () => { S.day = today; openTape();
      const sh = document.getElementById("sheet"); eq(sh.querySelectorAll("input[id^=tp-]").length, 5); eq(sh.querySelector("#tp-waist").placeholder, "32"); sh.innerHTML = ""; });
    scene({ settings: { unit: "lb", stdSex: "f" } }, () => { openTape(); const sh = document.getElementById("sheet"); ok(sh.querySelector("#tp-hips"), "hips"); sh.innerHTML = ""; });
  });
  test("tape: cm in kg mode, stored as inches", () => scene({ settings: { unit: "kg" } }, () => { eq(fromTape("81.3"), 32.01); eq(toTape(32), 81.3); eq(tapeUnit(), "cm"); }));

  // Backups are checked before restore replaces anything
  const goodBackup = { "settings/main": { unit: "lb" }, ...Object.fromEntries(Object.entries(session(ago(1), entry("goblet", 30, 8))).map(([k, v]) => ["sessions/" + k, v])),
    "routines/a": { name: "A", items: [{ ex: "goblet", sets: 3, r: 8 }] }, "exercises/x": { name: "X", muscles: { quads: 1 } }, ["body/" + today]: { weightLb: 150 } };
  test("backup: a normal backup passes", () => eq(backupProblem(goodBackup), null));
  test("backup: the old artifact format converts and passes", () => eq(backupProblem(backupDocs({ sessions: { [today]: { date: today, entries: [] } }, routines: {}, settings: { unit: "lb" } })), null));
  test("backup: malformed files are refused with a reason", () => {
    ok(backupProblem({ ...goodBackup, ["sessions/" + today]: { entries: "nope" } })?.includes("malformed"), "entries not a list");
    ok(backupProblem({ ...goodBackup, ["sessions/" + today]: { entries: [{ ex: "goblet", sets: [5] }] } })?.includes("malformed"), "set not an object");
    ok(backupProblem({ ...goodBackup, "sessions/yesterday": { entries: [] } })?.includes("date"), "bad date");
    ok(backupProblem({ ...goodBackup, "users/x": {} })?.includes("unexpected"), "unknown collection");
    ok(backupProblem({ ...goodBackup, "routines/a": { name: "A" } })?.includes("routine"), "routine without items");
    ok(backupProblem({ ...goodBackup, "settings/main": null })?.includes("malformed"), "null doc");
  });

  test("error report: quoted text and long numbers are blanked, property names kept", () => {
    eq(Report.scrub(`Unexpected token 'a', "my squat note" is not valid JSON`), `Unexpected token 'a', "…" is not valid JSON`);
    eq(Report.scrub("Cannot read properties of undefined (reading 'sets')"), "Cannot read properties of undefined (reading 'sets')");
    eq(Report.scrub("id 1234567890 and `tpl ${x}`"), "id # and `…`");
    eq(Report.scrub("x".repeat(500)).length, 200);
  });
  test("error report: only the app's own files, as a short path", () => {
    const own = location.origin + location.pathname.replace(/[^/]*$/, "");
    eq(Report.where(own + "app.js?v=2", 12, 3), "app.js:12:3");
    eq(Report.where("chrome-extension://abc/inject.js", 1, 1), null);
    eq(Report.where("https://www.gstatic.com/firebasejs/x.js", 1, 1), null);
    eq(Report.where(`TypeError: x\n    at f (https://www.gstatic.com/fb.js:1:2)\n    at g (${own}setup.js:40:9)`), "setup.js:40:9");
    eq(Report.where("no stack here"), null);
  });
  test("error report: browser family only", () => {
    eq(Report.browser("Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1"), "Safari 18 · iOS");
    eq(Report.browser("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"), "Chrome 131 · Mac");
    eq(Report.browser("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0"), "Edge 131 · Windows");
  });
  test("error report: other sites' errors and local copies send nothing", () => {
    eq(Report.make("Script error.", "app.js:1:1"), null); eq(Report.make("boom", null), null);
    const r = Report.make('bad "secret"', "app.js:5:1");
    eq([r.msg, r.at, Object.keys(r).sort()], ['bad "…"', "app.js:5:1", ["at", "browser", "build", "msg"]]);
    const realFetch = window.fetch; let calls = 0; window.fetch = () => { calls++; return Promise.resolve(new Response("{}")); };
    try { Report.send(r); } finally { window.fetch = realFetch; }
    eq(calls, 0, "sent from 127.0.0.1");
  });
  test("theme: per device, Auto clears the choice", () => {
    const saved = localStorage.getItem("il-theme"), applied = [], realApply = window.applyTheme;
    window.applyTheme = v => applied.push(v);
    try {
      eq(setThemePref("dark"), "dark"); eq(localStorage.getItem("il-theme"), "dark"); eq(themePref(), "dark");
      eq(setThemePref("light"), "light"); eq(themePref(), "light");
      eq(setThemePref("system"), "system"); eq(localStorage.getItem("il-theme"), null); eq(themePref(), "system");
      eq(setThemePref("purple"), "system", "unknown value");
      localStorage.setItem("il-theme", "purple"); eq(themePref(), "system", "bad stored value");
      eq(applied, ["dark", "light", "system", "system"]);
    } finally { window.applyTheme = realApply; saved == null ? localStorage.removeItem("il-theme") : localStorage.setItem("il-theme", saved); }
  });

  // ---------- New exercises, tests and milestones ----------
  test("exercises: every built-in has a how-to", () => { const miss = BUILTIN.filter(e => !GUIDE[e.id]).map(e => e.id); eq(miss, []); });
  test("exercises: new core work joins the rotation", () => {
    eq(["dead_bug", "farmer", "suitcase", "w_crunch"].map(coreType), ["brace", "brace", "rotate", "flex"]);
  });
  test("exercises: carries take a load and the farmer's carry counts per hand", () => { ok(LOADED_HOLD.has("farmer") && LOADED_HOLD.has("suitcase")); ok(PER_HAND.has("farmer") && !PER_HAND.has("suitcase")); });
  test("exercises: gear decides carries and step-ups", () => scene({ settings: { unit: "lb", equip: { have: ["barbell", "plates"] } } }, () => {
    ok(!canDo("farmer") && !canDo("step_up") && canDo("bk_calf") && canDo("nordic"));
  }));
  test("exercises: a Nordic curl picked by a balanced session gets a few slow reps", () => scene({
    settings: { unit: "lb", week: { mode: "auto" }, equip: { have: ["barbell", "plates"] }, prefs: { fav: ["nordic"] } } },
    () => { const it = buildSession(today).items.find(i => i.ex === "nordic"); if (it) eq([it.r, it.rHi], [3, 6]); else eq(REP_OVERRIDE.nordic, { r: 3, rHi: 6 }); }));
  test("calf test: typical count follows BMI and sex", () => {
    scene({ settings: { unit: "lb", stdSex: "m", heightIn: 70 }, health: { [ago(1)]: { weightLb: 160 } } }, () => eq(calfNorm(today).median, 28));
    scene({ settings: { unit: "lb", stdSex: "f", heightIn: 70 }, health: { [ago(1)]: { weightLb: 160 } } }, () => eq(calfNorm(today).median, 25));
    scene({ settings: { unit: "lb", stdSex: "m" } }, () => eq([calfNorm(today).median, calfNorm(today).low], [26, 13]));
  });
  test("calf test: an uneven pair is flagged with the weaker side", () => scene({ settings: { unit: "lb", stdSex: "m" }, tests: { [ago(3)]: { calfL: 20, calfR: 27 } } }, () => {
    const c = calfRead(today); eq([c.weak, c.lvl], ["left", "warn"]);
  }));
  test("calf test: both legs come from the same day", () => scene({ settings: { unit: "lb", stdSex: "m" },
    tests: { [ago(40)]: { calfL: 20, calfR: 28 }, [ago(3)]: { calfL: 26 } } }, () => {
    const c = calfRead(today); eq([c.L, c.R, c.weak], [26, null, null]);
  }));
  test("calf test: within 10% isn't flagged, and the latest result counts", () => scene({ settings: { unit: "lb", stdSex: "m" },
    tests: { [ago(60)]: { calfL: 10, calfR: 30 }, [ago(3)]: { calfL: 27, calfR: 28 } } }, () => {
    const c = calfRead(today); eq([c.L, c.R, c.weak, c.lvl], [27, 28, null, "good"]);
  }));
  test("core balance: McGill's ratios, ACE's worked example", () => scene({ tests: { [ago(2)]: { flex: 120, ext: 150, sideR: 88, sideL: 92 } } }, () => {
    const r = coreRead(today).rows; eq(r.map(x => x.k), ["fe", "lr", "se"]); ok(r.every(x => x.ok)); near(r[0].r, .8);
  }));
  test("core balance: a weak back hold shows up", () => scene({ tests: { [ago(2)]: { flex: 120, ext: 90, sideR: 80, sideL: 80 } } }, () => {
    const r = coreRead(today).rows; eq(r.map(x => x.ok), [false, true, false]);
  }));
  test("core balance: results from different days combine", () => scene({ tests: { [ago(20)]: { sideR: 60, sideL: 70 }, [ago(2)]: { flex: 100, ext: 140 } } }, () => {
    const r = coreRead(today).rows; eq(r.map(x => x.k), ["fe", "lr", "se"]); ok(!r[1].ok);
  }));
  test("farmer's carry: the heaviest hold of 30 s or more, against bodyweight", () => scene({ health: { [ago(1)]: { weightLb: 160 } },
    sessions: { ...session(ago(5), { ex: "farmer", sets: [{ w: 90, r: 20, done: true }, { w: 80, r: 35, done: true }] }) } }, () => {
    const c = carryRead(today); eq([c.w, c.step], [80, 2]); eq(c.next[0], .75);
  }));

  const todayDom = () => { const saved = S.day; S.day = today; try { const b = document.createElement("div"); b.innerHTML = renderToday(); return b; } finally { S.day = saved; } };
  const oneRoutine = { r: { id: "r", name: "R", items: [{ ex: "pullup", sets: 3, r: 6, w: 0 }] } };
  test("today: the plan comes before the body strip, and low readiness is said once", () => scene({ routines: oneRoutine, health: { [today]: { readiness: 40, sleepScore: 60, hrv: 48 } } }, () => {
    const b = todayDom(), plan = b.querySelector(".today-plan"), strip = b.querySelector(".bstrip");
    ok(plan.compareDocumentPosition(strip) & Node.DOCUMENT_POSITION_FOLLOWING, "order");
    eq(b.querySelectorAll(".ring").length, 1, "rings"); eq((b.textContent.match(/readiness is/gi) || []).filter(Boolean).length <= 1, true, "repeated");
    ok(b.querySelector(".readyline").textContent.includes("Low readiness"));
  }));
  test("today: poor readiness never says only that; without Garmin there's no readiness line and other cautions stay", () => {
    scene({ routines: oneRoutine, health: { [today]: { readiness: 15 } } }, () => ok(todayDom().querySelector(".readyline").textContent.includes("Poor readiness")));
    scene({ routines: oneRoutine, health: { [today]: { sleepScore: 40 } } }, () => { const b = todayDom(); ok(!b.querySelector(".readyline")); ok(b.querySelector("[aria-label=Plan] .msgs").textContent.includes("Sleep score")); });
  });
  test("plan card: shows the reps Start will load when you've outgrown the routine's number", () => scene({ routines: oneRoutine,
    sessions: { ...session(ago(5), entry("pullup", 0, 8)) } }, () => {
    const st = startNumbers(oneRoutine.r.items[0], today, false, null); eq([st.n, st.r], [3, 8]);
    const row = [...todayDom().querySelectorAll(".pxrow")].find(x => x.textContent.includes("Pull-up")); if (row) ok(row.textContent.includes("3×8"), row.textContent);
  }));
  test("coach card: advice says suggests, questions say asks", () => {
    ok(askCard([{ t: "x", lvl: "info", tell: true }]).includes("Coach suggests")); ok(askCard([{ t: "x?", lvl: "info" }]).includes("Coach asks"));
  });
  test("setup: every tab's title row has the gear; strength lists lifts first; Garmin mornings are on the body sheet", () => scene({
    sessions: { ...session(ago(9), entry("deadlift", 50, 5)), ...session(ago(2), entry("deadlift", 60, 5)) }, settings: { unit: "lb", stdSex: "m" },
    health: { [ago(1)]: { readiness: 60, sleepScore: 70, weightLb: 160 }, [ago(2)]: { weightLb: 160 } } }, () => {
    for (const h of [todayDom().innerHTML, renderWeek(), (S.progPage = null, renderProgress())]) ok(h.includes('data-act="opensetup"'));
    const st = renderStrength(today); ok(st.indexOf("Your lifts") < st.indexOf("Strength levels"), "lifts first");
    ok(!renderBody().includes("Last 7 mornings")); eq((recoveryTable(today).match(/<tr>/g) || []).length, 2, "header and one morning");
    openBody(); const sh = document.getElementById("sheet"); ok(sh.textContent.includes("Last 7 mornings")); sh.innerHTML = ""; S.liveSheet = null;
  }));

  /* Training away from home */
  const away = (have = [], more = {}) => ({ unit: "lb", stdSex: "m", ...more, away: { on: true, have } });
  const awaySess = (day, ...entries) => ({ [day]: { date: day, entries, away: true, routine: "auto" } });
  const bw160 = { [ago(1)]: { weightLb: 160 } };
  const ids = b => b.items.map(x => x.ex);
  test("away: only gear-free exercises, never one logged by weight, and it says why there's no pulling", () => scene({ settings: away(), health: bw160 }, () => {
    const b = buildSession(today); ok(b.items.length >= 3, "too short"); for (const id of ids(b)) { ok(canDo(id), id); ok(exById(id).kind !== "weight", id); }
    ok(b.why.some(w => w.includes("nothing to pull on"))); ok(b.name.startsWith("Away: ")); ok(!ids(b).some(id => ["hpull", "vpull"].includes(subOf(id))));
  }));
  test("away: a table brings rows, a bar pull-ups, a band the band row", () => {
    for (const [g, sub] of [["table", "hpull"], ["pullupBar", "vpull"], ["bands", "hpull"]]) scene({ settings: away([g]), health: bw160 }, () => ok(ids(buildSession(today)).some(id => subOf(id) === sub), g));
    scene({ settings: away(["bands"]), health: bw160 }, () => ok(ids(buildSession(today)).includes("band_row")));
  });
  test("away: the first step follows your strength level", () => {
    const at = w => scene({ settings: away(), health: bw160, sessions: session(ago(5), entry("bench", w, 5)) }, () => movesFor("hpress", today)[0]);
    eq([at(30), at(115), at(230)], ["incline_pushup", "pushup_feet", "archer_pushup"]);
  });
  test("away: topping the range moves up a step, a grinder stays, falling short moves down", () => {
    const at = (r, eff) => scene({ settings: away(), health: bw160, sessions: awaySess(ago(4), entry("pushup", 0, r, eff)) }, () => movesFor("hpress", today)[0]);
    eq([at(15, "solid"), at(15, "hard"), at(10, "solid"), at(5, "hard")], ["pushup_feet", "pushup", "pushup", "incline_pushup"]);
  });
  test("away: an aching wrist gets the step that loads it least; sharp pain stops pressing on it", () => {
    const press = sev => scene({ settings: away(), health: bw160, sessions: { ...awaySess(ago(4), entry("pushup_feet", 0, 10)), [today]: { date: today, entries: [], issues: [{ k: "joint:wrist", sev }] } } },
      () => ids(buildSession(today)).filter(id => ["hpress", "vpress"].includes(subOf(id))));
    eq(press(2).includes("pushup_feet"), false, "moderate"); ok(press(3).every(id => (JOINT.wrist[id] || 0) * 3 < 1.5), "severe");
  });
  test("away: sore quads rest the squat", () => scene({ settings: away(), health: bw160, sessions: { [today]: { date: today, entries: [], issues: [{ k: "sore:quads", sev: 2 }] } } },
    () => eq(ids(buildSession(today)).filter(id => !isCare(id) && (exById(id).muscles.quads || 0) >= .75), [])));
  test("away: added load stays home, and comes back with you", () => {
    const home = session(ago(9), entry("pullup", 25, 5)), it = { ex: "pullup", sets: 3, r: 4, rHi: 10 };
    scene({ settings: away(["pullupBar"]), health: bw160, sessions: { ...home } }, () => { const st = startNumbers(it, today); eq([st.w, st.r], [0, 10]); eq(newEntry("pullup", today).sets[0].w, 0); });
    scene({ settings: { unit: "lb" }, health: bw160, sessions: { ...home, ...awaySess(ago(3), entry("pullup", 0, 9)) } }, () => { const st = startNumbers(it, today); eq([st.w, st.r], [25, 5]); });
  });
  test("away: routines give way to a built session, and the rotation picks up after the last one done at home", () => {
    const routines = { a: { id: "a", name: "A", items: [{ ex: "deadlift", sets: 3, r: 5, w: 0 }] }, b: { id: "b", name: "B", items: [{ ex: "bb_row", sets: 3, r: 5, w: 0 }] } };
    const sessions = { [ago(9)]: { date: ago(9), routine: "a", entries: [entry("deadlift", 50, 5)] }, ...awaySess(ago(3), entry("pushup", 0, 10)) };
    scene({ routines, sessions, settings: away() }, () => { const p = planDay(today); eq([p.kind, p.routine.id], ["lift", "auto"]); });
    scene({ routines, sessions, settings: { unit: "lb" } }, () => { const p = planDay(today); eq([p.kind, p.routine.id], ["lift", "b"]); });
  });
  test("away: home suggestions never use the away exercises", () => scene({ settings: { unit: "lb", week: { lifts: 3, cardio: 3, cardioMin: 110, mode: "auto" }, equip: { have: [] } }, health: bw160 }, () => {
    ok(!ids(buildSession(today)).some(id => AWAY_ONLY.has(id))); ok(!similarEx("bench", today).some(e => AWAY_ONLY.has(e.id)));
    ok(!gearUnlocks(today).some(u => u.alone.some(id => AWAY_ONLY.has(id))));
  }));
  test("away: three weeks of high-rep sessions after a normal home month don't set off a joint-load warning", () => {
    const sessions = {}, settings = away(["table"]);
    for (let d = 49; d > 21; d -= 7) for (const k of [0, 2, 4]) Object.assign(sessions, session(ago(d - k), entry("deadlift", 100, 6), entry("bench", 100, 8), entry("bb_row", 80, 8), entry("goblet", 40, 10)));
    scene({ settings, health: bw160, sessions }, () => {
      const hot = [];
      for (let d = 21; d >= 1; d--) if (d % 7 === 0 || d % 7 === 5 || d % 7 === 3) {
        const b = adaptRoutine(buildSession(ago(d)), ago(d)); S.sessions[ago(d)] = { date: ago(d), away: true, routine: "auto", entries: b.items.map(it => { const n = startNumbers(it, ago(d)); return { ex: it.ex, effort: "solid", rHi: it.rHi, sets: sets(0, Math.min(it.rHi, n.r + 2), n.n) }; }) };
        const jr = jointRatios(ago(d)); for (const j of JOINT_ORDER) if (jr[j].ratio > 1.5 && jr[j].acute > JOINT_FLOOR) hot.push(`${d}:${j} ${jr[j].ratio.toFixed(2)} ${S.sessions[ago(d)].entries.map(x => x.ex + " " + x.sets.length + "x" + x.sets[0].r)}`);
      }
      eq(hot, []);
    });
  });
  test("away: a real jump in joint load still warns", () => scene({ settings: away(), health: bw160, sessions: Object.assign({}, ...[1, 2, 3, 4].map(d => awaySess(ago(d), entry("archer_pushup", 0, 12, "solid", 6)))) },
    () => ok(jointRatios(today).wrist.ratio > 1.5)));
  const awayPress = (settings, ...rows) => scene({ settings, health: bw160, sessions: Object.assign({}, ...rows) }, () => movesFor("hpress", today)[0]);
  test("away: easier on purpose (eased or slow) doesn't cost you your step", () => {
    const top = awaySess(ago(8), entry("pushup_feet", 0, 12));
    eq(awayPress(away(), top, awaySess(ago(3), { ...entry("incline_pushup", 0, 10), eased: true })), "pushup_feet");
    eq(awayPress(away(), top, awaySess(ago(3), { ...entry("pushup_feet", 0, 6), slow: { w: [0] } })), "pushup_feet");
    scene({ settings: away(), health: bw160, sessions: top }, () => eq([isEased("pushup", today), isEased("pushup_feet", today), isEased("archer_pushup", today)], [true, false, false]));
  });
  test("away: a loaded backpack counts as harder, not as falling short", () => scene({ settings: away(["pullupBar"]), health: bw160, sessions: awaySess(ago(3), entry("pullup", 25, 3)) },
    () => eq(movesFor("vpull", today)[0], "pullup")));
  test("away: a swap takes the new step's rep range; a home swap you can't do away is ignored", () => {
    const items = [{ ex: "archer_pushup", sets: 3, r: 6, rHi: 12, w: 0 }], pre = to => ({ [today]: { date: today, entries: [], pre: { archer_pushup: to } } });
    scene({ settings: away(), sessions: pre("pushup") }, () => { const [x] = applyPre(items, today); eq([x.ex, x.r, x.rHi], ["pushup", 8, 15]); });
    scene({ settings: away(), sessions: pre("bench") }, () => eq(applyPre(items, today)[0].ex, "archer_pushup"));
  });
  test("away: a saved routine is swapped to your own steps", () => {
    const r = { id: "r", name: "R", items: [{ ex: "bench", sets: 3, r: 5, rHi: 8, w: 0 }] };
    scene({ settings: away(), health: bw160, routines: { r }, sessions: session(ago(6), entry("bench", 230, 5)) }, () => { const x = adaptRoutine(r, today).items.find(i => subOf(i.ex) === "hpress"); eq([x.ex, x.r, x.rHi], ["archer_pushup", 6, 12]); });
  });
  test("away: past days follow when it was on, and the last set shown is what you can do there", () => {
    scene({ settings: { unit: "lb" } }, () => {
      S.settings.away = awaySwitch(true, ago(6)); eq([awayOn(ago(7)), awayOn(ago(6)), awayOn(today)], [false, true, true]);
      S.settings.away = awaySwitch(false, ago(1)); eq([awayOn(ago(7)), awayOn(ago(6)), awayOn(ago(2)), awayOn(ago(1)), awayOn(today)], [false, true, true, false, false]);
      const s = { date: ago(2), entries: [] }; markAway(s); ok(s.away);
    });
    scene({ settings: away(["pullupBar"]), health: bw160, sessions: session(ago(9), entry("pullup", 25, 5)) }, () => ok(progression("pullup", today).text.includes("3×10"), progression("pullup", today).text));
  });
  test("away: home never asks about away exercises, offers no dead end, and the bar follows you", () => {
    const ytw = Object.assign({}, ...[12, 14, 16].map(d => awaySess(ago(d), entry("prone_ytw", 0, 12))));
    scene({ sessions: ytw }, () => eq(droppedLifts(today), []));
    scene({ settings: { unit: "lb", week: { mode: "auto" }, prefs: { fav: ["pushup_feet"] } } }, () => { openSwap({ pre: "pushup", orig: "pushup", rid: "auto" }); const sh = document.getElementById("sheet");
      ok(sh.querySelector('[data-act="swap"][data-id="pushup_feet"]'), "offered"); ok(!sh.querySelector('[data-act="swapalways"][data-id="pushup_feet"]'), "dead end"); sh.innerHTML = ""; });
    const hang = have => scene({ settings: away(have), sessions: { [today]: { date: today, entries: [], issues: [{ k: "joint:shoulder", sev: 1 }] } } }, () => mobilityFor(today).some(m => m[0] === "Dead hang"));
    eq([hang([]), hang(["pullupBar"])], [false, true]);
  });
  test("away: the switch is there after a finished workout too", () => scene({ settings: away(), sessions: { [today]: { ...awaySess(today, entry("pushup", 0, 10))[today], finished: true } } }, () => ok(todayDom().querySelector('[data-act="awaysheet"]'))));
  test("away: Today shows the switch, the sheet lists the gear, and starting marks the session", () => {
    scene({ settings: away(["table"]), health: bw160 }, () => {
      ok(todayDom().querySelector('[data-act="awaysheet"]')); openAway(); const sh = document.getElementById("sheet");
      eq(sh.querySelector('[data-k="table"]').getAttribute("aria-pressed"), "true"); eq(sh.querySelectorAll('[data-act="awaygear"]').length, 3); sh.innerHTML = "";
      const s = { entries: [] }; markAway(s); ok(s.away); openSwap({ pre: "pushup", orig: "pushup", rid: "auto" }); ok(!sh.textContent.includes("From now on")); sh.innerHTML = "";
    });
  });

  const failed = results.filter(r => !r.ok);
  document.title = failed.length ? `${failed.length} FAILED` : "all passed";
  document.getElementById("view").innerHTML = `<pre>${esc(results.map(r => `${r.ok ? "ok  " : "FAIL"} ${r.name}${r.msg ? `\n     ${r.msg}` : ""}`).join("\n"))}\n\n${results.length - failed.length} of ${results.length} passed</pre>`;
  fetch("/results", { method: "POST", body: JSON.stringify(results) }).catch(() => {});
}
// Let the app finish starting first, so its own render can't land on top of the results
const waitBoot = setInterval(() => { if (S.mode !== "loading") { clearInterval(waitBoot); setTimeout(run, 800); } }, 50);
})();
