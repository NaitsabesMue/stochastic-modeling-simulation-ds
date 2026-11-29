/* The same event loop drives the historical replays, the decision evidence and the live experiment. */
const QueueModel = (() => {
  "use strict";
  const DAY = 86400;

  class Random {
    constructor(seed) {
      this.state = Math.max(1, Math.trunc(seed) % 2147483647);
    }
    uniform() {
      this.state = this.state * 16807 % 2147483647;
      return this.state / 2147483647;
    }
    exponential() { return -Math.log(this.uniform()); }
    normal() { return Math.sqrt(2 * this.exponential()) * Math.cos(2 * Math.PI * this.uniform()); }
    gamma(shape) {
      if (shape < 1) return this.gamma(shape + 1) * this.uniform() ** (1 / shape);
      const d = shape - 1 / 3, c = 1 / Math.sqrt(9 * d);
      for (;;) {
        const normal = this.normal(), v = (1 + c * normal) ** 3;
        if (v > 0 && Math.log(this.uniform()) < normal ** 2 / 2 + d * (1 - v + Math.log(v))) return d * v;
      }
    }
  }

  // Every call carries one normal and one exponential draw. All service and
  // patience models transform the same two draws, so switching a model keeps
  // the comparison matched. A recorded duration replaces the draw in a replay.
  function makeCall(model, rng, time, epoch, kind, high, focal, known = true, recorded = 0) {
    const z = rng.normal(), h = rng.exponential();
    const rates = model.three;
    let left = h, band = 0;
    while (band < 2 && left > 60 * rates[band]) { left -= 60 * rates[band]; band++; }
    const pool = model.poolOf[kind];
    const draw = ([m, s]) => Math.exp(m + s * z);
    const byPeriod = draw(model.service.byPeriod[pool][epoch]);
    return {time, epoch, pool, high, focal, known,
      pooled: draw(model.service.pooled), byType: draw(model.service.byType[kind]), byPeriod,
      recorded: recorded > 0 ? recorded : byPeriod,
      constant: h / model.constant, three: 60 * band + left / rates[band]};
  }

  // A profile has one capacity per half-hour. A level such as 7.3 keeps seven
  // agents for the half-hour and an eighth for its first 0.3 × 30 minutes.
  function addShifts(shifts, model, offset, profile, focal) {
    profile.forEach((level, bin) => {
      const time = offset + bin * model.bin, whole = Math.floor(level + 1e-9), part = level - whole;
      const epoch = model.edges.findIndex(edge => edge > bin * model.bin) - 1;
      if (part > 1e-6) {
        shifts.push({time, n: whole + 1, epoch, focal});
        shifts.push({time: time + part * model.bin, n: whole, epoch, focal});
      } else shifts.push({time, n: whole, epoch, focal});
    });
  }

  function generateDay(calls, model, profile, offset, variableDemand, rng) {
    const phi = profile.dispersion;
    const factor = variableDemand && phi > 0 ? phi * rng.gamma(1 / phi) : 1;
    profile.meanCounts.forEach((average, epoch) => {
      if (average === 0) return;
      const start = offset + model.edges[epoch], end = offset + model.edges[epoch + 1];
      const meanGap = (end - start) / (factor * average);
      const marks = profile.marks[epoch];
      const total = marks.reduce((sum, pair) => sum + pair[1], 0);
      for (let time = start + meanGap * rng.exponential(); time < end; time += meanGap * rng.exponential()) {
        let u = rng.uniform() * total, mark = 0;
        for (const [code, count] of marks) {
          mark = code;
          if ((u -= count) < 0) break;
        }
        calls.push(makeCall(model, rng, time, epoch, Math.floor(mark / 2), mark % 2 === 1, true));
      }
    });
  }

  // One simulated day starts empty at midnight. The fitted night has about one
  // request, so the previous day leaves nothing behind. The schedule continues
  // into the next morning so that late callers reach an outcome.
  function makeTrial(model, group, settings, rng) {
    const demandRng = new Random(1 + Math.floor(rng.uniform() * 2147483646));
    const profile = model.groups[group];
    const calls = [];
    generateDay(calls, model, profile, 0, settings.demand === "gamma", demandRng);
    const shifts = profile.capacity[settings.capacity].map(levels => {
      const pool = [];
      addShifts(pool, model, 0, levels, true);
      addShifts(pool, model, DAY, levels, false);
      return pool;
    });
    return {calls, shifts};
  }

  // A staffing plan adds or removes general agents by period on the focal day.
  function capacity(shift, change, pool) {
    const delta = pool === 0 && shift.focal && change.agents ? change.agents[shift.epoch] || 0 : 0;
    return Math.max(0, shift.n + delta);
  }

  function runPool(calls, members, shifts, settings, change, pool, waits) {
    const queues = [[], []], head = [0, 0], finishes = [];
    const scale = settings.scale || 1;
    let arrival = 0, shift = 0, available = 0;
    while (arrival < members.length || head[0] < queues[0].length || head[1] < queues[1].length) {
      const nextArrival = arrival < members.length ? calls[members[arrival]].time : Infinity;
      const nextShift = shift < shifts.length ? shifts[shift].time : Infinity;
      const now = Math.min(nextArrival, nextShift, ...finishes);
      if (now === Infinity) break;
      for (let j = finishes.length - 1; j >= 0; j--) {
        if (finishes[j] <= now) finishes.splice(j, 1);
      }
      while (shift < shifts.length && shifts[shift].time <= now) available = capacity(shifts[shift++], change, pool);
      while (arrival < members.length && calls[members[arrival]].time <= now) {
        const index = members[arrival++];
        queues[Number(settings.order === "credit" && calls[index].high)].push(index);
      }
      // An agent on a call when capacity falls completes that call. New
      // service starts once the number on calls is below the new capacity.
      while (finishes.length < available) {
        const regular = queues[0][head[0]], high = queues[1][head[1]];
        if (regular === undefined && high === undefined) break;
        let lane = 0;
        if (regular === undefined || (high !== undefined && calls[high].time - 90 < calls[regular].time)) lane = 1;
        const index = queues[lane][head[lane]++], call = calls[index], wait = now - call.time;
        if (settings.patience !== "none" && wait > call[settings.patience]) continue;
        waits[index] = wait;
        finishes.push(now + call[settings.service] * scale);
      }
    }
    // -1 denotes a caller who hung up. A caller with unlimited patience and no
    // future capacity has no outcome and is recorded as -2.
    if (settings.patience === "none") {
      for (let lane = 0; lane < 2; lane++) {
        for (let j = head[lane]; j < queues[lane].length; j++) waits[queues[lane][j]] = -2;
      }
    }
  }

  // Each pool has its own agents and its own line. Calls must be in time order.
  function runQueue(calls, shifts, settings, change = {}) {
    const waits = new Float64Array(calls.length).fill(-1);
    const members = shifts.map(() => []);
    calls.forEach((call, i) => members[call.pool].push(i));
    shifts.forEach((schedule, pool) => runPool(calls, members[pool], schedule, settings, change, pool, waits));
    return waits;
  }

  // General agent-hours scheduled in each period of the focal day.
  function agentHours(shifts, change, periods) {
    const hours = new Array(periods).fill(0);
    shifts[0].forEach((shift, i) => {
      if (shift.focal) hours[shift.epoch] += capacity(shift, change, 0) * (shifts[0][i + 1].time - shift.time) / 3600;
    });
    return hours;
  }

  function emptyCounts() {
    return {n: 0, served: 0, abandon: 0, timely: 0, seconds: 0, groups: [0, 0], groupTimely: [0, 0]};
  }

  function record(counts, wait, high) {
    counts.n++;
    counts.groups[Number(high)]++;
    if (wait === -1) counts.abandon++;
    if (wait < 0) return;
    counts.served++;
    counts.seconds += wait;
    if (wait <= 60) { counts.timely++; counts.groupTimely[Number(high)]++; }
  }

  function metrics(counts, min = 1) {
    const percent = (v, n) => n >= min ? 100 * v / n : null;
    return [percent(counts.timely, counts.n), percent(counts.abandon, counts.n),
      counts.served >= min ? counts.seconds / counts.served : null,
      percent(counts.groupTimely[0], counts.groups[0]), percent(counts.groupTimely[1], counts.groups[1])];
  }

  // Counts by period for the callers of the focal day, with the whole day last.
  function tally(calls, waits, periods) {
    const totals = Array.from({length: periods + 1}, emptyCounts);
    calls.forEach((call, i) => {
      if (!call.focal || !call.known) return;
      record(totals[call.epoch], waits[i], call.high);
      record(totals[periods], waits[i], call.high);
    });
    return totals;
  }

  return {DAY, Random, makeCall, addShifts, generateDay, makeTrial, runQueue, capacity, agentHours,
    emptyCounts, record, metrics, tally};
})();
if (typeof module !== "undefined" && module.exports) module.exports = QueueModel;
