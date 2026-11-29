"use strict";
const report = JSON.parse(el("report-data").textContent);
initChoices(-1, ["byPeriod", "byType", "pooled", "recorded"]);
options(el("pool"), model.pools.map((name, i) => [i, name + " agents"]));
el("pool-note").textContent = "On the fit dates, " + report.pools.internetOnlyAgents
  + " agents took internet calls only and handled " + report.pools.internetShare + "% of them.";
const partNames = {fit: "1–14 November", validation: "15–30 November", test: "December"};
const replayKey = (choice, service = choice.service) => [service, choice.patience, choice.order, choice.capacity].join("/");

// Compare a replay with the records for one day type and one set of dates.
// `gap` is replay minus observed for the whole day, in percentage points.
// `error` weights each period's absolute gap by its requests with known outcomes.
function score(key, part, group) {
  const check = report.periods[part][group], replay = report.replays[key][part][group];
  let weight = 0, total = 0;
  model.epochs.forEach((_, j) => {
    const observed = check.epochs[j].observed[0], simulated = replay[j][0];
    if (!Number.isFinite(observed) || !Number.isFinite(simulated)) return;
    weight += check.epochs[j].known;
    total += check.epochs[j].known * Math.abs(simulated - observed);
  });
  const observed = check.epochs[whole].observed;
  return {observed, replay: replay[whole], gap: replay[whole][0] - observed[0], lost: replay[whole][1] - observed[1],
    error: weight ? total / weight : NaN};
}

function render() {
  const choice = choices(), part = el("split").value;
  const group = model.groups[choice.group], check = report.periods[part][choice.group];
  const i = Number(choice.period) === -1 ? whole : Number(choice.period);
  const selected = check.epochs[i];
  const fitted = choice.service === "recorded" ? "byPeriod" : choice.service;
  const key = replayKey(choice);
  const replay = report.replays[key][part][choice.group];
  const expected = [...group.meanCounts, group.meanCounts.reduce((a,b) => a+b, 0)];
  const phi = choice.demand === "gamma" ? group.dispersion : 0;
  const sd = expected.map(mean => Math.sqrt(mean + phi * mean ** 2));
  for (const p of ["fit", "validation", "test"]) el("stage-" + p).classList.toggle("active", part === p);
  el("scope").textContent = group.days + " " + groupNames[choice.group] + " training dates · "
    + check.n + " dates in this comparison · all parameters fitted on 1–14 November.";

  // The three checks of the selected assumptions.
  tableRows("verdict", Object.keys(partNames).map(p => {
    const given = score(replayKey(choice, "recorded"), p, choice.group);
    const forecast = score(replayKey(choice, fitted), p, choice.group);
    const role = {fit: "fit", validation: "compare", test: "final check"}[p];
    return [partNames[p] + " · " + role + " · " + report.periods[p][choice.group].n + " dates", fmt(given.observed[0], "%"),
      fmt(given.replay[0], "%"), fmt(given.gap, " pp", true), fmt(given.error, " pp"),
      fmt(forecast.replay[0], "%"), fmt(forecast.gap, " pp", true), fmt(forecast.error, " pp")];
  }));
  // When the forecast beats the replay with real call lengths in December, say why:
  // December calls ran longer than the fit, and that error offsets the capacity error.
  const given = score(replayKey(choice, "recorded"), "test", choice.group);
  const forecast = score(replayKey(choice, fitted), "test", choice.group);
  const meanCall = p => report.periods[p][choice.group].epochs[whole].service?.observed[0];
  const longer = 100 * (meanCall("test") / meanCall("fit") - 1);
  const cancel = Math.abs(forecast.gap) < Math.abs(given.gap) && given.gap < 0 && forecast.gap > given.gap && longer >= 3;
  el("verdict-why").hidden = !cancel;
  if (cancel) el("verdict-why").textContent = "Why is the forecast closer in December than the replay with real call lengths? "
    + "December calls averaged " + fmt(meanCall("test"), " s") + ", " + fmt(longer, "%", false, 0) + " longer than on 1–14 November. "
    + "With the real call lengths the model serves " + fmt(-given.gap, " points") + " too few callers within a minute: "
    + "that is the error of the agents, patience and queue order. The forecast draws the shorter November call lengths, "
    + "which pushes it " + fmt(forecast.gap - given.gap, " points") + " the other way. The two errors largely cancel, "
    + "so its small December gap is partly luck. The staffing decision therefore also runs a scenario with longer calls.";
  el("verdict-note").textContent = "Settings shown: fitted call lengths " + serviceNames[fitted].toLowerCase()
    + "; agents available " + capacityNames[choice.capacity].toLowerCase()
    + ". Period error: the absolute gaps of the seven periods, averaged with weights equal to their callers.";

  el("detail-title").textContent = i === whole ? "Fit over the whole day" : model.epochs[i] + " · " + clockRange(i);
  el("counts").textContent = selected.requests.toLocaleString() + " agent requests · "
    + selected.known.toLocaleString() + " known outcomes · " + selected.services.toLocaleString()
    + " services of at least 10 seconds.";
  const service = selected.service;
  const rows = [
    ["Requests per date", fmt(selected.countMean), fmt(expected[i])],
    ["Standard deviation across dates (requests)", fmt(selected.countSD), fmt(sd[i])],
    ["Mean service duration", fmt(service?.observed[0], " s"), fmt(service?.fitted[fitted][0], " s")],
    ["Services over 10 min", fmt(service?.observed[1], "%"), fmt(service?.fitted[fitted][1], "%")]
  ];
  const rates = choice.patience === "three" ? model.three : Array(3).fill(choice.patience === "none" ? 0 : model.constant);
  ["0–1 min", "1–2 min", "after 2 min"].forEach((band, j) => {
    const rate = value => Number.isFinite(value) ? value.toFixed(2) : "—";
    rows.push(["Abandonments / minute waiting, " + band, rate(selected.hazard[j]), rate(60 * rates[j])]);
  });
  tableRows("inputs", rows);
  tableRows("outcomes", names.map((name,j) => [name, fmt(selected.observed[j], units[j]), fmt(replay[i][j], units[j])]));
  const daily = [];
  const errors = [];
  report.daily.forEach((day, d) => {
    if (day.group !== choice.group || day.split !== part) return;
    const obs = day.timely[i], sim = report.perDate[key][d][i];
    daily.push([day.date, fmt(obs, "%"), fmt(sim, "%"),
      Number.isFinite(obs) && Number.isFinite(sim) ? fmt(sim - obs, " pp", true) : "—"]);
    if (Number.isFinite(obs) && Number.isFinite(sim)) errors.push(sim - obs);
  });
  tableRows("daily-rows", daily);
  const above = errors.filter(e => e > 0).length;
  el("daily-error").textContent = errors.length ? "By date, the replay differs from the record by "
    + fmt(errors.reduce((a,b) => a + Math.abs(b), 0) / errors.length, " percentage points") + " on average. It is higher on "
    + above + " of " + errors.length + " dates."
    : "No date in this selection has five known outcomes for a daily comparison.";

  const g = el("graph").value;
  const metric = {timely:0, abandon:1, wait:2}[g];
  const input = metric === undefined;
  const pairs = model.epochs.map((_,j) => {
    const e = check.epochs[j];
    if (g === "count") return [e.countMean, expected[j]];
    if (g === "sd") return [e.countSD, sd[j]];
    if (g === "service") return [e.service?.observed[0], e.service?.fitted[fitted][0]];
    return [e.observed[metric], replay[j][metric]];
  });
  profileChart("profile", pairs, input ? (g === "service" ? " s" : "") : units[metric], !input && metric < 2 ? 100 : null);
  el("graph-note").textContent = g === "service"
    ? "Recorded durations of at least 10 seconds, by the period of the request. The fitted value is the mean of the selected service model for the same calls."
    : input ? "Each observation is one date’s request count in that clock period. The model predicts the mean and spread of such counts."
    : "The replay uses the recorded request times, call types and priorities of every date with " + report.repetitions
      + " matched sets of draws. The figures pool callers by their request time.";

  // Recorded activity and the capacity each assumption reads from it.
  const pool = Number(el("pool").value);
  tableRows("activity", model.epochs.map((name,j) => {
    const e = check.epochs[j].pools[pool], train = report.periods.fit[choice.group].epochs[j].pools[pool];
    return [name + " · " + clockRange(j), fmt(e.waitingShare, "%"), fmt(e.busy), fmt(e.whileWaiting), e.peakRange.join("–"),
      fmt(train.whileWaiting), fmt(meanCapacity(choice.group, choice.capacity, pool, j))];
  }));
  const trainBusy = report.periods.fit[choice.group].epochs[i].pools[pool].busyShare, nowBusy = selected.pools[pool].busyShare;
  el("occupancy-label").textContent = "Share of clock time with each number of " + model.pools[pool].toLowerCase()
    + " agents on calls · " + (i === whole ? "whole day" : clockRange(i));
  tableRows("occupancy", Array.from({length:Math.max(trainBusy.length,nowBusy.length)}, (_, n) =>
    [String(n), fmt(trainBusy[n] || 0, "%"), fmt(nowBusy[n] || 0, "%")]));

  // Change one assumption at a time from the reference model.
  const reference = {service: "byPeriod", patience: "three", order: "fifo", capacity: "waiting"};
  const ladder = [["Chosen model", {}],
    ["Call lengths: recorded for each caller", {service: "recorded"}],
    ["Call lengths: lognormal by call type", {service: "byType"}],
    ["Call lengths: one lognormal for all calls", {service: "pooled"}],
    ["Patience: one constant rate", {patience: "constant"}],
    ["Patience: nobody hangs up", {patience: "none"}],
    ["Order: 90-second priority credit", {order: "credit"}],
    ["Capacity: spare agents when nobody waits", {capacity: "mixed"}],
    ["Capacity: daily peak of busy agents", {capacity: "peak"}]];
  tableRows("ladder", ladder.map(([label, change]) => {
    const variant = replayKey({...reference, ...change});
    const later = score(variant, "validation", choice.group), final = score(variant, "test", choice.group);
    return [label, fmt(later.gap, " pp", true), fmt(later.error, " pp"), fmt(later.lost, " pp", true),
      fmt(final.gap, " pp", true), fmt(final.error, " pp"), fmt(final.lost, " pp", true)];
  }));
  for (const id of ["to-sim","start-sim"]) el(id).href = otherPage("lecture6_simulation.html");
}
for (const id of [...fields, "split", "graph", "pool"]) el(id).addEventListener("change", render);
render();
