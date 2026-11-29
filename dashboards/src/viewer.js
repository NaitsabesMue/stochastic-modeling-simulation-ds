"use strict";
/* Animate one day of the call centre: callers arrive, wait, reach an agent or hang up. */
const DAY = QueueModel.DAY, END = DAY + 1800;
const recorded = window.RECORDED_DAYS || null;
const colour = {regular: "#007266", priority: "#a95913", internet: "#2b69a4", lost: "#b3261e",
  ink: "#17313a", muted: "#52666c", line: "#d5dfda", idle: "#ffffff", off: "#eef2ef"};
const classOf = item => item.pool === 1 ? "internet" : item.high ? "priority" : "regular";
const hhmmss = t => {
  const s = Math.floor(t);
  return [Math.floor(s / 3600) % 24, Math.floor(s / 60) % 60, s % 60].map(x => String(x).padStart(2, "0")).join(":");
};
const epochOf = time => Math.max(0, model.edges.findIndex(edge => edge > time % DAY) - 1);

/* ---------- Build a day: one item per caller ---------- */
// item: arrive, start (null if never served), end (service end, or the moment of leaving the line),
// seat, pool, high, lost (hung up), known.
function recordedDay(date) {
  const items = recorded[date].calls.map(([time, kind, high, wait, outcome, duration, seat]) => ({
    arrive: time, start: outcome === 1 ? time + wait : null, end: outcome === 1 ? time + wait + duration : time + wait,
    seat, pool: model.poolOf[kind], high: Boolean(high), lost: outcome === 0, known: outcome !== -1}));
  // An agent counts as present from their first call of the day to the end of their last.
  const seats = model.pools.map(() => []);
  for (const item of items) {
    if (item.start === null || item.seat < 0) continue;
    const seat = seats[item.pool][item.seat] ??= {from: item.start, to: item.end};
    seat.from = Math.min(seat.from, item.start);
    seat.to = Math.max(seat.to, item.end);
  }
  return {items, seats, capacity: null};
}

function modelDay(source, date, settings, seed) {
  const rng = new QueueModel.Random(seed);
  let calls, shifts;
  if (source === "replay") {
    const day = recorded[date];
    calls = day.calls.map(([time, kind, high, , outcome, duration]) =>
      QueueModel.makeCall(model, rng, time, epochOf(time), kind, Boolean(high), true, outcome !== -1, duration));
    shifts = model.groups[day.group].capacity[settings.capacity].map(levels => {
      const pool = [];
      QueueModel.addShifts(pool, model, 0, levels, true);
      QueueModel.addShifts(pool, model, DAY, levels, false);
      return pool;
    });
  } else ({calls, shifts} = QueueModel.makeTrial(model, "work", {...settings, demand: "gamma"}, rng));
  const waits = QueueModel.runQueue(calls, shifts, settings);
  const items = calls.map((call, i) => {
    const served = waits[i] >= 0;
    const leave = settings.patience === "none" ? END : call.time + call[settings.patience];
    return {arrive: call.time, start: served ? call.time + waits[i] : null,
      end: served ? call.time + waits[i] + call[settings.service] * settings.scale : leave,
      seat: -1, pool: call.pool, high: call.high, lost: !served, known: call.known};
  });
  // Seat each served caller with the lowest-numbered agent who is free at that moment.
  const free = model.pools.map(() => []);
  for (const item of items.filter(item => item.start !== null).sort((a, b) => a.start - b.start)) {
    const pool = free[item.pool];
    let seat = pool.findIndex(until => until <= item.start);
    if (seat === -1) seat = pool.length;
    pool[seat] = item.end;
    item.seat = seat;
  }
  return {items, seats: free.map(pool => pool.map(() => null)), capacity: shifts};
}

// Per-minute profile of callers waiting and agents on calls, for the timeline.
function profile(day) {
  const minutes = END / 60, waiting = new Float32Array(minutes), busy = new Float32Array(minutes);
  const add = (series, from, to) => {
    for (let m = Math.max(0, Math.floor(from / 60)); m < Math.min(minutes, to / 60); m++) {
      series[m] += (Math.min(to, (m + 1) * 60) - Math.max(from, m * 60)) / 60;
    }
  };
  for (const item of day.items) {
    add(waiting, item.arrive, item.start ?? item.end);
    if (item.start !== null) add(busy, item.start, item.end);
  }
  return {waiting, busy};
}
function capacityAt(day, pool, time) {
  let n = 0;
  for (const shift of day.capacity[pool]) {
    if (shift.time > time) break;
    n = shift.n;
  }
  return n;
}

/* ---------- Draw ---------- */
function prepare(canvas, height) {
  const ratio = window.devicePixelRatio || 1, width = canvas.clientWidth;
  if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    canvas.style.height = height + "px";
  }
  const ctx = canvas.getContext("2d");
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, width, height);
  return [ctx, width];
}
function dot(ctx, x, y, r, fill, stroke, dashed) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, 2 * Math.PI);
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) {
    ctx.setLineDash(dashed ? [3, 3] : []);
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.setLineDash([]);
  }
}

// One panel shows the general pool above the internet pool. Each pool has
// its waiting line on the left and its agents on the right.
function drawScene(canvas, day, time, flash) {
  const [ctx, width] = prepare(canvas, 250);
  const split = Math.max(260, width * 0.56), bands = [{top: 26, height: 132}, {top: 190, height: 50}];
  const state = {waiting: 0, busy: 0, requests: 0, timely: 0, lost: 0, served: 0, wait: 0};
  ctx.font = "600 12px system-ui, sans-serif";
  ctx.textBaseline = "middle";
  model.pools.forEach((name, pool) => {
    const band = bands[pool], members = day.items.filter(item => item.pool === pool);
    const line = members.filter(item => item.arrive <= time && time < (item.start ?? item.end));
    const calls = members.filter(item => item.start !== null && item.start <= time && time < item.end);
    const gone = members.filter(item => item.lost && item.end <= time && time - item.end < flash);
    state.waiting += line.length;
    state.busy += calls.length;
    for (const item of members) {
      if (!item.known || item.arrive > time) continue;
      if (item.start !== null && item.start <= time) {
        state.requests++; state.served++; state.wait += item.start - item.arrive;
        state.timely += item.start - item.arrive <= 60;
      } else if (item.lost && item.end <= time) { state.requests++; state.lost++; }
    }
    ctx.fillStyle = colour.muted;
    ctx.textAlign = "left";
    ctx.fillText((pool === 0 ? "Banking calls" : "Internet calls") + " · " + line.length + " waiting", 4, band.top - 12);
    // Waiting callers: the longest wait stands next to the agents.
    const gap = 13, perRow = Math.max(4, Math.floor((split - 40) / gap)), rows = Math.floor(band.height / gap) - 1;
    line.slice(0, perRow * rows).forEach((item, i) => {
      const x = split - 30 - (i % perRow) * gap, y = band.top + 8 + Math.floor(i / perRow) * gap;
      const waited = time - item.arrive;
      dot(ctx, x, y, 4.5, colour[classOf(item)], waited > 60 ? colour.ink : null);
    });
    if (line.length > perRow * rows) {
      ctx.fillStyle = colour.ink;
      ctx.fillText("+" + (line.length - perRow * rows) + " more", 4, band.top + band.height - 6);
    }
    // Callers who have just hung up leave below the line.
    gone.slice(-perRow).forEach((item, i) => {
      const x = split - 30 - i * gap, y = band.top + band.height - 6;
      ctx.globalAlpha = 1 - (time - item.end) / flash;
      dot(ctx, x, y, 4.5, null, colour.lost);
      ctx.strokeStyle = colour.lost;
      ctx.beginPath();
      ctx.moveTo(x - 3, y - 3); ctx.lineTo(x + 3, y + 3); ctx.moveTo(x + 3, y - 3); ctx.lineTo(x - 3, y + 3);
      ctx.stroke();
      ctx.globalAlpha = 1;
    });
    // Agents: on a call, free, or away.
    const bySeat = new Map(calls.map(item => [item.seat, item]));
    const available = day.capacity ? capacityAt(day, pool, time) : null;
    const present = seat => available !== null ? seat < available : day.seats[pool][seat] && day.seats[pool][seat].from <= time && time < day.seats[pool][seat].to;
    const count = Math.max(day.seats[pool].length, available ?? 0), step = 30, across = Math.max(3, Math.floor((width - split - 10) / step));
    ctx.fillStyle = colour.muted;
    const on = Array.from({length: count}, (_, seat) => bySeat.has(seat) || present(seat)).filter(Boolean).length;
    ctx.fillText(name + " agents · " + calls.length + " on calls" + (available !== null ? " · " + available + " scheduled" : " · " + on + " present"), split, band.top - 12);
    for (let seat = 0; seat < count; seat++) {
      const x = split + 14 + (seat % across) * step, y = band.top + 16 + Math.floor(seat / across) * step, item = bySeat.get(seat);
      if (item) {
        dot(ctx, x, y, 11, colour[classOf(item)]);
        ctx.beginPath();                      // the white wedge grows as the call proceeds
        ctx.moveTo(x, y);
        ctx.arc(x, y, 7, -Math.PI / 2, -Math.PI / 2 + 2 * Math.PI * (time - item.start) / (item.end - item.start));
        ctx.closePath();
        ctx.fillStyle = "rgba(255,255,255,.75)";
        ctx.fill();
      } else if (present(seat)) dot(ctx, x, y, 11, colour.idle, colour.regular);
      else dot(ctx, x, y, 11, colour.off, colour.line, true);
    }
  });
  ctx.strokeStyle = colour.line;
  ctx.beginPath();
  ctx.moveTo(0, 172); ctx.lineTo(width, 172);
  ctx.stroke();
  return state;
}

function drawTimeline(canvas, panels, time, top) {
  const [ctx, width] = prepare(canvas, 64 * panels.length + 18);
  const x = t => 34 + (width - 40) * t / END;
  panels.forEach((panel, i) => {
    const base = 64 * (i + 1) - 6, scale = 50 / top;
    ctx.fillStyle = "#c9dcd3";
    ctx.beginPath();
    ctx.moveTo(x(0), base);
    panel.profile.waiting.forEach((v, m) => ctx.lineTo(x(m * 60), base - Math.min(50, v * scale)));
    ctx.lineTo(x(END), base);
    ctx.fill();
    ctx.strokeStyle = colour.regular;
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    panel.profile.busy.forEach((v, m) => m ? ctx.lineTo(x(m * 60), base - Math.min(50, v * scale)) : ctx.moveTo(x(0), base - v * scale));
    ctx.stroke();
    ctx.fillStyle = colour.muted;
    ctx.font = "11px system-ui, sans-serif";
    ctx.textAlign = "right";
    ctx.fillText(String(top), 30, base - 46);
    ctx.fillText("0", 30, base - 2);
    ctx.textAlign = "left";
    ctx.fillText(panel.label, x(0) + 4, base - 50);
  });
  ctx.textAlign = "center";
  ctx.fillStyle = colour.muted;
  for (const edge of model.edges) {
    ctx.strokeStyle = colour.line;
    ctx.beginPath();
    ctx.moveTo(x(edge), 4); ctx.lineTo(x(edge), 64 * panels.length);
    ctx.stroke();
    ctx.fillText(clock(edge), x(edge), 64 * panels.length + 10);
  }
  ctx.strokeStyle = colour.lost;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(x(time), 2); ctx.lineTo(x(time), 64 * panels.length);
  ctx.stroke();
}

/* ---------- Controls and animation loop ---------- */
const view = {time: 8.5 * 3600, playing: false, panels: [], top: 10, last: 0};
function settingsNow() {
  return {service: el("service").value, patience: el("patience").value, order: el("order").value,
    capacity: el("capacity").value, scale: Number(el("scale").value) || 1};
}
function rebuild() {
  const date = el("date").value, mode = el("mode").value, seed = Number(el("seed").value) || 1;
  view.panels = [];
  if (recorded) {
    const info = recorded[date];
    view.panels.push({canvas: el("scene-a"), stats: "stats-a", day: recordedDay(date), label: "Bank records (historical)"});
    el("title-a").textContent = "What the bank recorded on " + date + " · " + groupNames[info.group];
    el("source-a-text").textContent = "Upper panel: the bank’s log for " + date + ". Every arrival, wait, call length, hang-up and agent is as recorded.";
  }
  const source = recorded ? mode : "simulated";
  const agents = capacityNames[el("capacity").value].toLowerCase();
  view.panels.push({canvas: el("scene-b"), stats: "stats-b", day: modelDay(source, date, settingsNow(), seed),
    label: source === "replay" ? "Model, recorded callers (simulated)" : "Model, simulated day"});
  el("title-b").textContent = source === "replay"
    ? "The model given the callers of " + date
    : "A simulated Sunday–Thursday · seed " + seed;
  const drawn = el("service").value === "recorded" ? "Patience is drawn at random; call lengths are as recorded."
    : "Call lengths and patience are drawn at random.";
  el("source-b-text").textContent = (recorded ? "Lower panel: " : "")
    + (source === "replay"
      ? "the callers of " + date + " enter the model at their recorded times, with their recorded call types and priorities. "
        + "The number of agents comes from the model (" + agents + "). " + drawn + " Every wait and hang-up is simulated."
      : "a whole day drawn from the model fitted on 1–14 November. Arrivals, call types, call lengths, patience and agents ("
        + agents + ") are all simulated. It corresponds to no recorded date.");
  for (const panel of view.panels) panel.profile = profile(panel.day);
  const peak = Math.max(...view.panels.flatMap(p => [...p.profile.waiting, ...p.profile.busy]));
  view.top = Math.max(10, 5 * Math.ceil(peak / 5));
  draw();
}
function draw() {
  const flash = 0.8 * Number(el("speed").value);
  for (const panel of view.panels) {
    const s = drawScene(panel.canvas, panel.day, view.time, flash);
    tableRows(panel.stats, [["Waiting now", String(s.waiting)], ["On calls now", String(s.busy)],
      ["Outcomes since midnight", String(s.requests)],
      ["Served within 1 min", fmt(s.requests ? 100 * s.timely / s.requests : NaN, "%")],
      ["Hung up", fmt(s.requests ? 100 * s.lost / s.requests : NaN, "%")],
      ["Mean wait among served", fmt(s.served ? s.wait / s.served : NaN, " s")]]);
  }
  drawTimeline(el("timeline"), view.panels, view.time, view.top);
  el("clock").textContent = hhmmss(view.time % DAY) + (view.time >= DAY ? " next day" : "");
  el("seek").value = String(Math.round(view.time));
}
function tick(now) {
  if (!view.playing) return;
  view.time = Math.min(END, view.time + Math.max(0, Math.min(0.1, (now - view.last) / 1000)) * Number(el("speed").value));
  view.last = now;
  if (view.time >= END) setPlaying(false);
  draw();
  requestAnimationFrame(tick);
}
function setPlaying(on) {
  view.playing = on;
  el("play").textContent = on ? "Pause" : "Play";
  if (on) {
    if (view.time >= END) view.time = 0;
    view.last = performance.now();
    requestAnimationFrame(tick);
  }
}

options(el("service"), ["byPeriod", "byType", "pooled", ...(recorded ? ["recorded"] : [])].map(key => [key, serviceNames[key]]));
options(el("patience"), [["three","Three rates by time waited"],["constant","One constant rate"],["none","No abandonment"]]);
options(el("order"), [["fifo","First come, first served"],["credit","90-second priority credit"]]);
options(el("capacity"), Object.entries(capacityNames));
options(el("jump"), [["", "Jump to…"], ...model.epochs.map((name, i) => [model.edges[i], name + " · " + clockRange(i)])]);
if (recorded) {
  const label = {fit: "fit", validation: "compare", test: "test"};
  options(el("date"), Object.entries(recorded).map(([date, info]) =>
    [date, date + " · " + groupNames[info.group] + " · " + label[info.split]]));
  el("date").value = "1999-12-14";
} else {
  for (const id of ["panel-a", "date-field", "mode-field", "source-a"]) el(id).hidden = true;
  el("missing").hidden = false;
}
el("seek").max = String(END);
for (const id of ["date", "mode", "seed", "service", "patience", "order", "capacity", "scale"]) el(id).addEventListener("change", rebuild);
el("speed").addEventListener("change", draw);
el("play").addEventListener("click", () => setPlaying(!view.playing));
el("seek").addEventListener("input", () => { view.time = Number(el("seek").value); draw(); });
el("jump").addEventListener("change", () => {
  if (el("jump").value !== "") { view.time = Number(el("jump").value); draw(); }
  el("jump").value = "";
});
el("timeline").addEventListener("click", event => {
  const box = el("timeline").getBoundingClientRect();
  view.time = Math.max(0, Math.min(END, END * (event.clientX - box.left - 34) / (box.width - 40)));
  draw();
});
window.addEventListener("resize", draw);
rebuild();
