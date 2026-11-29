"use strict";
const model = JSON.parse(document.getElementById("model-data").textContent);
const el = id => document.getElementById(id);
const whole = model.epochs.length;
const fields = ["group", "period", "demand", "service", "patience", "order", "capacity"];
const groupNames = {work: "Sunday–Thursday", fri: "Friday", sat: "Saturday"};
const names = ["Served within 1 min", "Abandonment", "Mean wait among served callers",
  "Within 1 min, priority 0 or 1", "Within 1 min, priority 2"];
const units = ["%", "%", " s", "%", "%"];
const serviceNames = {byPeriod: "Lognormal by period and agent pool", byType: "Lognormal by call type",
  pooled: "One lognormal", recorded: "Recorded durations"};
const capacityNames = {waiting: "Busy while callers wait", mixed: "Busy while callers wait, spare otherwise",
  peak: "Daily peak of busy agents"};
const clock = value => String(value / 3600).padStart(2, "0") + ":00";
const clockRange = i => clock(model.edges[i]) + "–" + clock(model.edges[i + 1]);
function options(node, choices) {
  if (node) for (const [value, label] of choices) node.add(new Option(label, value));
}
function initChoices(initialPeriod, services) {
  options(el("group"), Object.entries(groupNames));
  options(el("period"), [[-1, "Whole day"], ...model.epochs.map((name, i) => [i, name + " · " + clockRange(i)])]);
  options(el("demand"), [["gamma","Rate varies between days"],["fixed","Same rate on comparable days"]]);
  options(el("service"), services.map(key => [key, serviceNames[key]]));
  options(el("patience"), [["three","Three rates by time waited"],["constant","One constant rate"],["none","No abandonment"]]);
  options(el("order"), [["fifo","First come, first served"],["credit","90-second priority credit"]]);
  options(el("capacity"), Object.entries(capacityNames));
  if (el("period")) el("period").value = String(initialPeriod);
  const query = new URLSearchParams(location.search);
  for (const id of fields) {
    if (el(id) && [...el(id).options].some(option => option.value === query.get(id))) el(id).value = query.get(id);
  }
}
// A page without one of the shared controls leaves that choice out of its links.
function choices() { return Object.fromEntries(fields.filter(id => el(id)).map(id => [id, el(id).value])); }
function otherPage(name) { return name + "?" + new URLSearchParams(choices()); }

function fmt(x, unit = "", signed = false, digits = 1) {
  if (!Number.isFinite(x)) return "—";
  const rounded = Number(x.toFixed(digits));
  return (signed && rounded > 0 ? "+" : rounded < 0 ? "−" : "") + Math.abs(rounded).toFixed(digits) + unit;
}
const range = (low, high, unit = "", digits = 1) => fmt(low, "", false, digits) + " to " + fmt(high, unit, false, digits);
// Mean capacity over one period, or over the staffed day when period is `whole`.
function meanCapacity(group, mode, pool, period) {
  const levels = model.groups[group].capacity[mode][pool];
  const first = period === whole ? 0 : model.edges[period] / model.bin;
  const last = period === whole ? levels.length : model.edges[period + 1] / model.bin;
  return levels.slice(first, last).reduce((a, b) => a + b, 0) / (last - first);
}
function tableRows(id, rows) {
  const body = el(id);
  body.replaceChildren();
  for (const values of rows) {
    const row = body.insertRow();
    values.forEach((value, i) => {
      const cell = document.createElement(i === 0 ? "th" : "td");
      if (!i) cell.scope = "row";
      cell.textContent = value;
      row.appendChild(cell);
    });
  }
}
function profileChart(id, series, unit, maximum) {
  const node = el(id);
  node.replaceChildren();
  const limit = maximum || Math.max(1, ...series.flat().filter(Number.isFinite));
  series.forEach((pair, i) => {
    const row = document.createElement("div");
    row.className = "barrow";
    const label = document.createElement("span");
    label.className = "barlabel";
    label.textContent = model.epochs[i];
    const times = document.createElement("small");
    times.textContent = clockRange(i);
    label.appendChild(times);
    const tracks = document.createElement("div");
    tracks.className = "tracks";
    tracks.setAttribute("aria-hidden", "true");
    const values = document.createElement("div");
    values.className = "values";
    for (const value of pair) {
      const track = document.createElement("div"), fill = document.createElement("i");
      track.className = "track";
      fill.style.width = (Number.isFinite(value) ? Math.min(100, 100 * value / limit) : 0) + "%";
      track.appendChild(fill);
      tracks.appendChild(track);
      const number = document.createElement("span");
      number.textContent = fmt(value, unit);
      values.appendChild(number);
    }
    row.append(label, tracks, values);
    node.appendChild(row);
  });
}
