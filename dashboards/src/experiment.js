"use strict";
const evidence = JSON.parse(el("decision-data").textContent);
initChoices(-1, ["byPeriod", "byType", "pooled"]);
const staffed = evidence.staffed, deltas = evidence.deltas, zero = deltas.indexOf(0);
const reference = evidence.scenarios[0];
const periodName = p => model.epochs[p] + " · " + clockRange(p);
const stepOf = (scenario, period, amount) => scenario.steps.find(s => s.period === period && s.amount === amount);
const across = values => [Math.min(...values), Math.max(...values)];
const percentile = (values, level) => [...values].sort((a, b) => a - b)[Math.round(level * (values.length - 1))];
const signedCount = n => (n > 0 ? "+" : n < 0 ? "−" : "") + Math.abs(n);

/* ---------- The staffing a decision rule asks for ---------- */
// `levels` and `lost` hold one value per entry of `deltas` for a single period.
// Return the index of the chosen change in general agents.
function choose(levels, lost, hours, rule, threshold) {
  if (rule === "level") {
    const index = levels.findIndex(level => level >= threshold);
    return index === -1 ? deltas.length : index;        // deltas.length: not reached within the range tested
  }
  let k = zero;
  while (k < deltas.length - 1 && (lost[k] - lost[k + 1]) / hours >= threshold) k++;
  if (k === zero) while (k > 0 && (lost[k - 1] - lost[k]) / hours < threshold) k--;
  return k;
}
function planLabel(index) {
  if (index >= deltas.length) return "more than +" + deltas.at(-1);
  if (index === 0) return signedCount(deltas[0]) + " or fewer";
  return signedCount(deltas[index]);
}
const planValue = index => deltas[Math.min(index, deltas.length - 1)];
function scenarioPlan(scenario, rule, threshold) {
  return staffed.map(p => choose(scenario.levels.map(row => row[p][0]), scenario.lost.map(row => row[p]),
    evidence.hours[p], rule, threshold));
}
function refitPlans(rule, threshold) {
  return evidence.bootLevels.map((levels, b) => staffed.map((p, j) =>
    choose(levels.map(row => row[j]), evidence.bootLost[b].map(row => row[j]), evidence.hours[p], rule, threshold)));
}
const planHours = plan => plan.reduce((sum, index, j) => sum + planValue(index) * evidence.hours[staffed[j]], 0);

const selected = () => evidence.scenarios.find(s => s.key === el("scenario").value);

function renderRule() {
  const rule = el("rule").value;
  const input = el("threshold");
  if (input.dataset.rule !== rule) {
    input.dataset.rule = rule;
    input.value = rule === "level" ? "75" : "5";
    input.min = rule === "level" ? "40" : "0.5";
    input.max = rule === "level" ? "95" : "30";
    input.step = rule === "level" ? "1" : "0.5";
    el("threshold-label").textContent = rule === "level" ? "Share served within 1 min (%)" : "Break-even: abandoned calls an agent-hour must prevent";
  }
  const threshold = Number(input.value);
  if (!Number.isFinite(threshold) || threshold <= 0) return;
  const plans = evidence.scenarios.map(s => scenarioPlan(s, rule, threshold));
  const refits = refitPlans(rule, threshold);
  tableRows("plan", staffed.map((p, j) => {
    const refit = refits.map(plan => plan[j]);
    const low = percentile(refit, 0.025), high = percentile(refit, 0.975);
    return [periodName(p), fmt(meanCapacity("work", reference.capacity, 0, p)), fmt(reference.levels[zero][p][0], "%"),
      ...plans.map(plan => planLabel(plan[j])),
      low === high ? planLabel(low) : planLabel(low) + " to " + planLabel(high)];
  }));
  const open = plan => plan.some(index => index >= deltas.length || index === 0);
  const totals = plans.map(plan => (open(plan) ? "beyond " : "") + fmt(planHours(plan), " h", true, 0));
  const refitHours = refits.map(planHours);
  tableRows("plan-total", [["Agent-hours per day against today", "", "", ...totals,
    fmt(percentile(refitHours, 0.025), "", true, 0) + " to " + fmt(percentile(refitHours, 0.975), " h", true, 0)]]);
  el("plan-note").textContent = (rule === "level"
    ? "Each cell is the smallest change in general agents that serves " + threshold + "% of that period’s callers within a minute."
      + " A negative number means the period would still meet the target with fewer agents."
    : "Each cell adds agents while one more agent-hour prevents at least " + threshold + " abandoned calls, and removes them while an agent-hour saved loses fewer than that."
      + " A break-even of " + threshold + " means one lost caller is worth 1/" + threshold + " of an agent-hour’s cost.")
    + " The first two columns describe the chosen model.";
  const chosen = plans[evidence.scenarios.indexOf(selected())];
  el("load-plan").dataset.plan = JSON.stringify(chosen.map(planValue));
  el("load-plan").textContent = "Test the plan for “" + selected().label + "” below";
}

/* ---------- Evidence tables ---------- */
function renderEvidence() {
  const check = evidence.check;
  // Pool callers over days, as the bank's own shares do.
  const pooled = (s, counts) => 100 * counts[zero][whole] / s.requests[whole];
  tableRows("calibration", [
    ...[["fit", "1–14 November"], ["validation", "15–30 November"], ["test", "December"]].map(([part, label]) =>
      ["Bank records, " + label + " · " + check[part].days + " days", fmt(check[part].observed[whole][0], "%"),
        fmt(check[part].observed[whole][1], "%"), fmt(check[part].meanService, " s", false, 0)]),
    ...evidence.scenarios.map(s => ["Simulated · " + s.label, fmt(pooled(s, s.timely), "%"), fmt(pooled(s, s.lost), "%"),
      fmt(check.fit.meanService * s.scale, " s", false, 0)])]);
  const levels = evidence.scenarios.map(s => pooled(s, s.timely));
  const later = [check.validation.observed[whole][0], check.test.observed[whole][0]];
  const inside = later.every(x => x >= Math.min(...levels) && x <= Math.max(...levels));
  const gap = part => fmt(check[part].forecast[whole][0] - check[part].observed[whole][0], " points", true);
  el("calibration-note").textContent = "Replaying the recorded requests, the chosen model is " + gap("validation")
    + " from the bank’s share served within a minute on 15–30 November and " + gap("test") + " in December. On the dates that supplied its inputs it is "
    + gap("fit") + ": early November ran better than the capacity measured while callers waited would allow. "
    + (inside ? "Both later sets of dates fall inside the range the four scenarios span."
      : "At least one later set of dates falls outside the range the four scenarios span, so read every figure below with extra caution.");

  const scenario = selected();
  tableRows("steps", staffed.map(p => {
    const add = stepOf(scenario, p, 1), cut = stepOf(scenario, p, -1), h = evidence.hours[p];
    return [periodName(p), fmt(h, " h", false, 0), fmt(scenario.levels[zero][p][0], "%"),
      fmt(add.share[0], " pp", true), fmt(-add.lost[0]), fmt(-add.lost[0] / h),
      fmt(cut.share[0], " pp", true), fmt(cut.lost[0]), fmt(cut.lost[0] / h)];
  }));
  el("steps-title").textContent = "Scenario: " + scenario.label;
  tableRows("uncertainty", staffed.map(p => {
    const add = stepOf(reference, p, 1), boot = evidence.bootSteps[reference.steps.indexOf(add)];
    const perDay = across(evidence.scenarios.map(s => -stepOf(s, p, 1).lost[0])), h = evidence.hours[p];
    return [periodName(p), fmt(-add.lost[0]), range(-add.lost[2], -add.lost[1]), range(-boot.lost[1], -boot.lost[0]),
      range(perDay[0], perDay[1]), range(perDay[0] / h, perDay[1] / h), fmt(evidence.best[p], "%", false, 0)];
  }));
  renderRule();
}

/* ---------- The recommendation, written from the same numbers ---------- */
function renderAnswer() {
  const perHour = (s, p) => -stepOf(s, p, 1).lost[0] / evidence.hours[p];
  const first = staffed.reduce((best, p) => perHour(reference, p) > perHour(reference, best) ? p : best);
  const firstEverywhere = evidence.scenarios.every(s => staffed.every(p => perHour(s, p) <= perHour(s, first)));
  const add = stepOf(reference, first, 1), boot = evidence.bootSteps[reference.steps.indexOf(add)];
  const perDay = across(evidence.scenarios.map(s => -stepOf(s, first, 1).lost[0]));
  const hourly = across(evidence.scenarios.map(s => perHour(s, first)));
  const cuts = evidence.scenarios.flatMap(s => staffed.map(p => ({p, lost: stepOf(s, p, -1).lost[0], h: evidence.hours[p],
    worse: stepOf(s, p, -1).lost[0] > -stepOf(s, p, 1).lost[0]})));
  const cheapest = cuts.reduce((a, b) => b.lost / b.h < a.lost / a.h ? b : a);
  const asymmetric = cuts.every(c => c.worse), cutRange = across(cuts.map(c => c.lost / c.h));
  const plans = evidence.scenarios.map(s => scenarioPlan(s, "level", 75));
  const hours = across(plans.map(planHours)), unreached = plans.some(plan => plan.some(i => i >= deltas.length));
  const peak = across(plans.map(plan => planValue(plan[staffed.indexOf(first)])));
  const check = evidence.check, day = part => check[part].observed[whole][0];
  const gap = part => fmt(check[part].forecast[whole][0] - day(part), " points", true);
  const items = [
    ["The model is good enough to rank options, and too uncertain to fix a roster.", "Chosen on 15–30 November and then frozen, it serves "
      + fmt(check.test.forecast[whole][0], "%") + " of December callers within a minute against " + fmt(day("test"), "%")
      + " recorded (" + gap("test") + "). Single December days differ from their replay by " + fmt(check.test.dailyError)
      + " points on average. The model is " + gap("fit") + " on early November itself. A version with spare agents fits those dates and is "
      + fmt(check.test.forecastSpare[whole][0] - day("test"), " points", true) + " in December. The scenarios below carry both."],
    ["A cut is hard to justify.", "Removing one general agent loses " + range(cutRange[0], cutRange[1])
      + " callers for each agent-hour saved, across all staffed periods and all four scenarios. The cheapest cut is in the "
      + model.epochs[cheapest.p].toLowerCase() + "."
      + (asymmetric ? " In every period a cut loses more callers than an added agent would save." : "")
      + " A cut pays only if the bank values an agent-hour above that many lost callers."],
    ["If the bank adds staff, start at " + clockRange(first) + ".", "One more general agent in the "
      + model.epochs[first].toLowerCase() + " avoids about " + fmt(-add.lost[0], "", false, 0) + " abandoned calls a day, or "
      + fmt(perHour(reference, first)) + " per agent-hour. The four scenarios give " + range(perDay[0], perDay[1], "", 0)
      + " a day (" + range(hourly[0], hourly[1]) + " per agent-hour). Refitting on resampled training days gives "
      + range(-boot.lost[1], -boot.lost[0], "", 0) + ". This period gives the most per agent-hour in "
      + fmt(evidence.best[first], "%", false, 0) + " of the refits" + (firstEverywhere ? " and in all four scenarios." : ".")],
    ["The records cannot fix the staffing a service target needs.", "Serving 75% of callers within a minute in every staffed period takes "
      + (unreached ? "at least " : "") + range(hours[0], hours[1], "", 0) + " extra agent-hours a day, depending on the scenario. The "
      + model.epochs[first].toLowerCase() + " alone needs " + (peak[0] === peak[1] ? signedCount(peak[0]) : signedCount(peak[0]) + " to " + signedCount(peak[1]))
      + " agents. The bank served " + fmt(day("test"), "%", false, 0) + " within a minute in December."],
    ["Measure before committing to more.", "The log never shows which agents were available, and December calls ran "
      + fmt(100 * (evidence.drift - 1), "%", false, 0) + " longer than in early November. Record the roster by half-hour, "
      + "run one extra agent at " + clockRange(first) + " on comparable days, and compare the abandoned calls with the forecast on this page."]
  ];
  const list = el("answer");
  list.replaceChildren();
  for (const [lead, text] of items) {
    const item = document.createElement("li"), strong = document.createElement("strong");
    strong.textContent = lead + " ";
    item.append(strong, text);
    list.appendChild(item);
  }
  staffed.forEach(p => { el("plan-" + p).value = Number(p === first); });
}

/* ---------- The live paired experiment ---------- */
const form = el("experiment");
let running = false;
function updateControls() {
  el("capacity-note").textContent = "General agents by period under this assumption: "
    + staffed.map(p => model.epochs[p] + " " + fmt(meanCapacity("work", el("capacity").value, 0, p))).join(" · ") + ".";
  for (const id of ["back-fit", "fit-link"]) el(id).href = otherPage("lecture6.html");
}
function changed() {
  updateControls();
  el("results").hidden = true;
  el("status").textContent = "Run the simulation to see these settings.";
}
function pairStats() { return {n:0, ref:0, alt:0, mean:0, m2:0}; }
function addPair(s, ref, alt) {
  if (!Number.isFinite(ref) || !Number.isFinite(alt)) return;
  s.n++;
  s.ref += ref;
  s.alt += alt;
  const diff = alt - ref, step = diff - s.mean;
  s.mean += step / s.n;
  s.m2 += step * (diff - s.mean);
}
function interval(s, unit = "") {
  if (s.n < 2) return "—";
  const half = 1.96 * Math.sqrt(s.m2 / (s.n - 1) / s.n);
  return "[" + fmt(s.mean - half) + ", " + fmt(s.mean + half) + "]" + unit;
}

async function run(event) {
  event?.preventDefault();
  if (running || !form.reportValidity()) return;
  const settings = {...choices(), group: "work", scale: Number(el("scale").value)};
  const agents = model.epochs.map((_, p) => staffed.includes(p) ? Number(el("plan-" + p).value) : 0);
  const change = {agents};
  const reps = Number(el("reps").value), seed = Number(el("seed").value), rng = new QueueModel.Random(seed);
  const stats = Array.from({length:whole + 1}, () => names.map(pairStats));
  const lost = Array.from({length:whole + 1}, pairStats);
  const controls = [...form.elements];
  let before, after;
  running = true;
  controls.forEach(node => {node.disabled = true;});
  el("results").hidden = true;
  try {
    for (let j = 0; j < reps; j++) {
      if (j % 16 === 0) {
        el("status").textContent = "Simulating day " + (j + 1) + " of " + reps + "…";
        await new Promise(resolve => setTimeout(resolve, 0));
      }
      const {calls, shifts} = QueueModel.makeTrial(model, settings.group, settings, rng);
      const base = QueueModel.tally(calls, QueueModel.runQueue(calls, shifts, settings), whole);
      const plan = QueueModel.tally(calls, QueueModel.runQueue(calls, shifts, settings, change), whole);
      before ??= QueueModel.agentHours(shifts, {}, whole);
      after ??= QueueModel.agentHours(shifts, change, whole);
      stats.forEach((row, p) => {
        const ref = QueueModel.metrics(base[p]), alt = QueueModel.metrics(plan[p]);
        row.forEach((s, i) => addPair(s, ref[i], alt[i]));
        addPair(lost[p], base[p].abandon, plan[p].abandon);
      });
    }
    const sum = values => values.reduce((a, b) => a + b, 0);
    const extra = sum(after) - sum(before);
    const moves = staffed.filter(p => agents[p]).map(p => signedCount(agents[p]) + " " + model.epochs[p].toLowerCase());
    el("scenario-label").textContent = groupNames[settings.group] + " · " + (moves.length ? moves.join(", ") : "no change")
      + " · " + capacityNames[settings.capacity].toLowerCase() + " · call lengths × " + settings.scale + " · seed " + seed;
    tableRows("totals", stats[whole].map((s,i) => {
      const changeUnit = units[i] === "%" ? " pp" : units[i];
      return [names[i], fmt(s.ref / s.n, units[i]), fmt(s.alt / s.n, units[i]),
        fmt(s.n ? s.mean : null, changeUnit, true), interval(s, changeUnit), String(s.n)];
    }));
    const day = lost[whole];
    el("staff-hours").textContent = "General agent-hours per day: " + fmt(sum(before)) + " today, " + fmt(sum(after))
      + " with the plan (" + fmt(extra, " hours", true) + "). Abandoned calls per day: " + fmt(day.ref / day.n) + " today, "
      + fmt(day.alt / day.n) + " with the plan, a change of " + fmt(day.mean, "", true) + " " + interval(day) + "."
      + (extra ? " That is " + fmt(-day.mean / extra) + " abandoned calls avoided per added agent-hour." : "");
    tableRows("periods", staffed.map(p => {
      const s = stats[p][0], h = evidence.hours[p];
      return [periodName(p), fmt(before[p] / h) + " → " + fmt(after[p] / h),
        fmt(s.ref / s.n, "%") + " → " + fmt(s.alt / s.n, "%"), fmt(s.n ? s.mean : null, " pp", true), interval(s),
        fmt(lost[p].mean, "", true) + " " + interval(lost[p])];
    }));
    profileChart("profile", stats.slice(0,whole).map(row => [row[0].ref / row[0].n,row[0].alt / row[0].n]), "%",100);
    el("status").textContent = reps + " paired days complete.";
    el("results").hidden = false;
  } catch (error) {
    el("status").textContent = "The simulation stopped. " + error.message;
  } finally {
    running = false;
    controls.forEach(node => {node.disabled = false;});
    updateControls();
  }
}

options(el("scenario"), evidence.scenarios.map(s => [s.key, s.label]));
const planInputs = el("plan-inputs");
for (const p of staffed) {
  const label = document.createElement("label"), input = document.createElement("input");
  label.textContent = model.epochs[p] + " · " + clockRange(p);
  Object.assign(input, {id: "plan-" + p, type: "number", min: "-10", max: "10", step: "1", value: "0", required: true});
  label.appendChild(input);
  planInputs.appendChild(label);
}
el("facts").textContent = "Sunday–Thursday · " + evidence.trials + " simulated days per scenario, every option on the same days · "
  + evidence.bootstraps + " refits of the chosen model on training dates drawn with replacement, " + evidence.bootTrials + " days each.";
renderAnswer();
renderEvidence();
updateControls();
el("scenario").addEventListener("change", renderEvidence);
el("rule").addEventListener("change", renderRule);
el("threshold").addEventListener("input", renderRule);
el("load-plan").addEventListener("click", () => {
  const plan = JSON.parse(el("load-plan").dataset.plan);
  staffed.forEach((p, j) => { el("plan-" + p).value = plan[j]; });
  for (const [id, value] of [["capacity", selected().capacity], ["scale", selected().scale]]) el(id).value = value;
  form.scrollIntoView({behavior: "smooth"});
  run();
});
form.addEventListener("change", changed);
form.addEventListener("submit", run);
run();
