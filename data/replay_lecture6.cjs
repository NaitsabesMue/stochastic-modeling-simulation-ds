/* Build aggregate queue checks and the staffing evidence locally. Only the Python builder reads the source files. */
"use strict";
const fs = require("node:fs");
const queue = require("../dashboards/src/queue.js");
const {days, model, refits, drift} = JSON.parse(fs.readFileSync(0, "utf8"));
const periods = model.epochs.length;
const round = (x, digits = 3) => x === null || !Number.isFinite(x) ? null : Number(x.toFixed(digits));

/* ---------- Part 1. Replay the recorded requests of both months ---------- */
const repetitions = 12;
const settings = [];
for (const service of ["recorded", "byPeriod", "byType", "pooled"]) {
  for (const patience of ["three", "constant", "none"]) {
    for (const order of ["fifo", "credit"]) {
      for (const capacity of ["mixed", "waiting", "peak"]) settings.push({service, patience, order, capacity});
    }
  }
}
const replays = {}, perDate = {};
for (const choice of settings) {
  const key = Object.values(choice).join("/");
  replays[key] = {};
  perDate[key] = days.map(() => new Array(periods + 1).fill(0));
  for (const {split, group} of days) {
    replays[key][split] ??= {};
    replays[key][split][group] ??= Array.from({length: periods + 1}, queue.emptyCounts);
  }
}
const epochOf = time => model.edges.findIndex(edge => edge > time) - 1;
const eligible = days.map(day => {
  const counts = new Array(periods + 1).fill(0);
  for (const [time, , , known] of day.calls) {
    if (!known) continue;
    counts[epochOf(time)]++;
    counts[periods]++;
  }
  return counts;
});
// The schedules follow the calendar. Two extra days let the last requests finish.
const schedules = {};
for (const mode of ["mixed", "waiting", "peak"]) {
  schedules[mode] = model.pools.map((_, pool) => {
    const shifts = [];
    for (let d = 0; d < days.length + 2; d++) {
      const group = days[Math.min(d, days.length - 1)].group;
      queue.addShifts(shifts, model, d * queue.DAY, model.groups[group].capacity[mode][pool], false);
    }
    return shifts;
  });
}
for (let rep = 0; rep < repetitions; rep++) {
  const rng = new queue.Random(14511 + rep * 773);
  const calls = [], indices = [];
  days.forEach((day, d) => {
    day.calls.forEach(([time, kind, high, known, duration]) => {
      calls.push(queue.makeCall(model, rng, d * queue.DAY + time, epochOf(time), kind, high, true, known, duration));
      indices.push(d);
    });
  });
  for (const choice of settings) {
    const key = Object.values(choice).join("/");
    const waits = queue.runQueue(calls, schedules[choice.capacity], choice);
    calls.forEach((call, i) => {
      if (!call.known) return;
      const d = indices[i], date = days[d], value = waits[i];
      const bins = replays[key][date.split][date.group];
      queue.record(bins[call.epoch], value, call.high);
      queue.record(bins[periods], value, call.high);
      if (value >= 0 && value <= 60) {
        perDate[key][d][call.epoch]++;
        perDate[key][d][periods]++;
      }
    });
  }
}
for (const key of Object.keys(replays)) {
  for (const split of Object.values(replays[key])) {
    for (const [group, bins] of Object.entries(split)) {
      split[group] = bins.map(counts => queue.metrics(counts, repetitions * 5).map(x => round(x)));
    }
  }
  perDate[key] = perDate[key].map((row, d) => row.map((sum, i) =>
    eligible[d][i] >= 5 ? round(100 * sum / (repetitions * eligible[d][i])) : null));
}

/* ---------- Part 2. Staffing evidence for Sunday–Thursday ---------- */
// Period 0 is the night, when the centre is closed to agent service.
const staffed = Array.from({length: periods - 1}, (_, i) => i + 1);
const deltas = [-2, -1, 0, 1, 2, 3, 4];
const plan = (only, amount) => ({agents: model.epochs.map((_, p) => p > 0 && (only === -1 || only === p) ? amount : 0)});
const steps = staffed.flatMap(period => [-1, 1].map(amount => ({period, amount, change: plan(period, amount)})));
const uniform = deltas.map(amount => plan(-1, amount));
const mean = values => values.reduce((a, b) => a + b, 0) / values.length;
function spread(values) {
  const m = mean(values);
  const se = Math.sqrt(values.reduce((sum, v) => sum + (v - m) ** 2, 0) / (values.length - 1) / values.length);
  return [m, m - 1.96 * se, m + 1.96 * se];
}
function percentile(values, level) {
  const sorted = [...values].sort((a, b) => a - b), position = level * (sorted.length - 1);
  const low = Math.floor(position), high = Math.ceil(position);
  return sorted[low] + (sorted[high] - sorted[low]) * (position - low);
}

// Run every plan on the same simulated days. Return one row of results per day.
function simulate(fitted, capacity, scale, trials, seed) {
  const rng = new queue.Random(seed);
  const choice = {service: "byPeriod", patience: "three", order: "fifo", scale};
  const result = {levels: deltas.map(() => []), lost: deltas.map(() => []), timely: deltas.map(() => []), requests: [],  // one row per day
    steps: steps.map(() => ({share: [], lost: [], served: []}))};
  for (let trial = 0; trial < trials; trial++) {
    const {calls, shifts} = queue.makeTrial(fitted, "work", {capacity, demand: "gamma"}, rng);
    const outcome = change => queue.tally(calls, queue.runQueue(calls, shifts, choice, change), periods);
    const share = counts => counts.n ? 100 * counts.timely / counts.n : null;
    let reference;
    uniform.forEach((change, j) => {
      const totals = outcome(change);
      if (deltas[j] === 0) reference = totals;
      result.levels[j].push(totals.map(share));
      result.lost[j].push(totals.map(counts => counts.abandon));
      result.timely[j].push(totals.map(counts => counts.timely));
    });
    result.requests.push(reference.map(counts => counts.n));
    steps.forEach(({period, change}, j) => {
      const totals = outcome(change);
      result.steps[j].share.push(share(totals[period]) - share(reference[period]));
      result.steps[j].lost.push(totals[periods].abandon - reference[periods].abandon);
      result.steps[j].served.push(totals[periods].timely - reference[periods].timely);
    });
  }
  return result;
}
const column = (rows, i) => rows.map(row => row[i]).filter(Number.isFinite);
const hours = period => (model.edges[period + 1] - model.edges[period]) / 3600;

// The first scenario is the model chosen on 15–30 November. The others change
// the two inputs the records leave open: call length and spare capacity.
const scenarios = [
  {key: "chosen", capacity: "waiting", scale: 1, label: "Chosen model"},
  {key: "longer", capacity: "waiting", scale: drift, label: "Longer calls"},
  {key: "spare", capacity: "mixed", scale: 1, label: "Spare agents"},
  {key: "spareLonger", capacity: "mixed", scale: drift, label: "Spare agents, longer calls"}
];
const trials = 400, seed = 2060;
for (const scenario of scenarios) {
  const run = simulate(model, scenario.capacity, scenario.scale, trials, seed);
  // levels[delta][period] = mean share served within a minute with its Monte Carlo interval.
  scenario.levels = run.levels.map(rows => Array.from({length: periods + 1}, (_, p) =>
    column(rows, p).length > 1 ? spread(column(rows, p)).map(x => round(x, 2)) : null));
  // lost[delta][period] = mean number of callers who hang up per day.
  scenario.lost = run.lost.map(rows => Array.from({length: periods + 1}, (_, p) => round(mean(column(rows, p)), 2)));
  scenario.timely = run.timely.map(rows => Array.from({length: periods + 1}, (_, p) => round(mean(column(rows, p)), 2)));
  scenario.requests = Array.from({length: periods + 1}, (_, p) => round(mean(column(run.requests, p)), 1));
  scenario.steps = steps.map(({period, amount}, j) => ({period, amount,
    share: spread(run.steps[j].share.filter(Number.isFinite)).map(x => round(x, 2)),
    lost: spread(run.steps[j].lost).map(x => round(x, 2)),
    served: spread(run.steps[j].served).map(x => round(x, 2))}));
}

// Estimation uncertainty. Every refit sees the same simulated random numbers,
// so the spread across refits comes from the resampled training dates.
const bootTrials = 60;
const boot = refits.map(refit => {
  const fitted = {...model, service: refit.service, constant: refit.constant, three: refit.three,
    groups: {work: refit.work}};
  const run = simulate(fitted, scenarios[0].capacity, scenarios[0].scale, bootTrials, seed);
  return {levels: run.levels.map(rows => staffed.map(p => mean(column(rows, p)))),
    lost: run.lost.map(rows => staffed.map(p => mean(column(rows, p)))),
    steps: run.steps.map(step => ({share: mean(step.share.filter(Number.isFinite)), lost: mean(step.lost),
      served: mean(step.served)}))};
});
const interval = values => [round(percentile(values, 0.025), 2), round(percentile(values, 0.975), 2)];
const bootSteps = steps.map((_, j) => ({share: interval(boot.map(b => b.steps[j].share)),
  lost: interval(boot.map(b => b.steps[j].lost)), served: interval(boot.map(b => b.steps[j].served))}));
// How often is each period the best place for one more agent, per agent-hour?
const best = new Array(periods).fill(0);
for (const refit of boot) {
  let winner = 0, value = -Infinity;
  steps.forEach(({period, amount}, j) => {
    const perHour = -refit.steps[j].lost / hours(period);
    if (amount === 1 && perHour > value) { value = perHour; winner = period; }
  });
  best[winner]++;
}
const decision = {trials, seed, bootstraps: refits.length, bootTrials, drift, deltas, staffed,
  hours: model.epochs.map((_, p) => hours(p)),
  scenarios, bootSteps, best: best.map(n => round(100 * n / refits.length, 1)),
  // [refit][delta][staffed period], kept so the page can apply a decision rule to every refit.
  bootLevels: boot.map(b => b.levels.map(row => row.map(x => round(x, 1)))),
  bootLost: boot.map(b => b.lost.map(row => row.map(x => round(x, 1))))};
process.stdout.write(JSON.stringify({repetitions, replays, perDate, decision}));
