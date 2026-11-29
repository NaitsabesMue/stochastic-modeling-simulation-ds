/* Hand-traced checks of the Lecture 6 queue engine. Run with: node data/test_lecture6_queue.cjs */
"use strict";
const assert = require("node:assert/strict");
const queue = require("../dashboards/src/queue.js");

const FOREVER = 1e9;
const call = (time, service, patience = FOREVER, extra = {}) =>
  ({time, epoch: 0, pool: 0, high: false, focal: true, known: true, byPeriod: service, three: patience, ...extra});
const staff = (...changes) => changes.map(([time, n]) => ({time, n, epoch: 0, focal: true}));
const rules = {service: "byPeriod", patience: "three", order: "fifo"};
const waits = (calls, shifts, settings = rules, change) => [...queue.runQueue(calls, shifts, settings, change)];

// One agent. The second caller waits for the first call to end.
assert.deepEqual(waits([call(0, 10), call(5, 20), call(30, 15)], [staff([0, 1])]), [0, 5, 0]);

// Two agents. The third caller takes whichever agent is free first.
assert.deepEqual(waits([call(0, 10), call(5, 20), call(8, 15)], [staff([0, 2])]), [0, 0, 2]);

// A caller whose patience ends before an agent is free hangs up (-1) and uses no agent time.
// Service starting exactly at the patience deadline still counts as served.
assert.deepEqual(waits([call(0, 100), call(1, 10, 50), call(2, 10, 98)], [staff([0, 1])]), [0, -1, 98]);

// With unlimited patience and no agents, a caller has no outcome (-2).
assert.deepEqual(waits([call(0, 10)], [staff([0, 0])], {...rules, patience: "none"}), [-2]);

// A staffing cut lets calls in progress finish. The waiting caller starts
// only when the number on calls is below the new capacity.
assert.deepEqual(waits([call(0, 50), call(0, 60), call(5, 5)], [staff([0, 2], [10, 1])]), [0, 0, 55]);

// The 90-second credit moves a priority caller ahead of a regular caller who arrived less than 90 seconds earlier.
const line = late => [call(0, 100), call(10, 10), call(late, 10, FOREVER, {high: true})];
assert.deepEqual(waits(line(50), [staff([0, 1])]), [0, 90, 60]);
assert.deepEqual(waits(line(50), [staff([0, 1])], {...rules, order: "credit"}), [0, 100, 50]);
assert.deepEqual(waits(line(150), [staff([0, 1], [200, 1])], {...rules, order: "credit"}), [0, 90, 0]);

// Each pool has its own agents. An internet call cannot use a free general agent.
const internet = call(0, 10, 30, {pool: 1});
assert.deepEqual(waits([call(0, 10), internet], [staff([0, 2]), staff([0, 0])]), [0, -1]);

// A service multiplier lengthens every call.
assert.deepEqual(waits([call(0, 10), call(5, 20)], [staff([0, 1])], {...rules, scale: 2}), [0, 15]);

// A small model with two 12-hour periods and four 6-hour capacity bins.
const model = {edges: [0, 43200, 86400], epochs: ["A", "B"], bin: 21600, poolOf: [0, 1], pools: ["General", "Internet"],
  service: {pooled: [4, 0.5], byType: [[4, 0.5], [5, 0.5]], byPeriod: [[[4, 0.5], [4.2, 0.5]], [[5, 0.5], [5, 0.5]]]},
  constant: 1 / 300, three: [1 / 300, 1 / 400, 1 / 600],
  groups: {work: {days: 1, meanCounts: [60, 90], dispersion: 0.02, marks: [[[0, 5], [1, 2], [2, 1]], [[0, 4], [3, 1]]],
    capacity: {waiting: [[1.5, 2, 3, 2.25], [1, 1, 1, 1]]}}}};
// A capacity of 1.5 means two agents for the first half of the bin and one for the rest.
const shifts = [];
queue.addShifts(shifts, {...model, bin: 1800}, 0, [1.5, 2], true);
assert.deepEqual(shifts.map(s => [s.time, s.n, s.epoch]), [[0, 2, 0], [900, 1, 0], [1800, 2, 0]]);

// Agent-hours follow the schedule, and a plan changes only the general agents of the focal day.
const trial = () => queue.makeTrial(model, "work", {capacity: "waiting", demand: "gamma"}, new queue.Random(7));
const day = trial();
const near = (values, expected) => values.forEach((v, i) => assert.ok(Math.abs(v - expected[i]) < 1e-9));
near(queue.agentHours(day.shifts, {}, 2), [21, 31.5]);
near(queue.agentHours(day.shifts, {agents: [1, -5]}, 2), [33, 0]);
assert.equal(queue.capacity(day.shifts[1][0], {agents: [1, 1]}, 1), 1);

// The same seed reproduces the day. Calls arrive in time order within the day.
const again = trial();
assert.deepEqual(day.calls.map(c => c.time), again.calls.map(c => c.time));
assert.ok(day.calls.every((c, i) => i === 0 || c.time >= day.calls[i - 1].time));
assert.ok(day.calls.every(c => c.time >= 0 && c.time < 86400 && c.epoch === Math.floor(c.time / 43200)));

// Outcomes are complete, and with unlimited patience an extra agent never lengthens anyone's wait.
// (With abandonment a caller can wait longer when someone ahead of them stays in line instead of hanging up.)
const settings = {...rules, patience: "none"};
for (let seed = 1; seed <= 50; seed++) {
  const {calls, shifts: schedule} = queue.makeTrial(model, "work", {capacity: "waiting", demand: "gamma"}, new queue.Random(seed));
  const base = queue.runQueue(calls, schedule, settings), more = queue.runQueue(calls, schedule, settings, {agents: [1, 1]});
  calls.forEach((c, i) => {
    assert.ok(base[i] >= 0 || base[i] === -2);
    if (c.pool === 0 && base[i] >= 0) assert.ok(more[i] >= 0 && more[i] <= base[i] + 1e-9);
    if (c.pool === 1) assert.equal(more[i], base[i]);
  });
  const totals = queue.tally(calls, queue.runQueue(calls, schedule, rules), 2);
  assert.equal(totals[2].n, calls.length);
  assert.equal(totals[2].served + totals[2].abandon, totals[2].n);
  assert.equal(totals[0].n + totals[1].n, totals[2].n);
}

// The generator reproduces its fitted inputs: mean count, patience and service means.
const rng = new queue.Random(11);
let count = 0, patience = 0, service = 0;
const days = 4000;
for (let d = 0; d < days; d++) {
  const calls = [];
  queue.generateDay(calls, model, model.groups.work, 0, true, rng);
  count += calls.length;
  for (const c of calls) { patience += c.constant; service += c.pooled; }
}
assert.ok(Math.abs(count / days - 150) < 1.5);
assert.ok(Math.abs(patience / count / 300 - 1) < 0.01);
assert.ok(Math.abs(service / count / Math.exp(4 + 0.125) - 1) < 0.01);
console.log("All queue engine checks passed.");
