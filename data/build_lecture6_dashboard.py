"""Fit the full-day model and build both offline Lecture 6 dashboards."""

import csv
import json
import math
import random
import statistics as stats
import subprocess
from bisect import bisect_right
from collections import Counter, defaultdict
from datetime import date, datetime, timedelta
from pathlib import Path

from anonymousbank_mornings import clock_seconds
from build_anonymousbank_week01 import EXPECTED_COLUMNS


ROOT = Path(__file__).resolve().parents[1]
PAGES = ROOT / "dashboards"
PRIVATE = ROOT / "data" / "private"      # Git ignored: event-level records stay on this machine
DAY = 86_400
BIN = 1_800
FIRST = date(1999, 11, 1)
HOURS = (0, 7, 8, 9, 11, 17, 23, 24)
EDGES = [hour * 3600 for hour in HOURS]
EPOCHS = ("Night", "Opening", "Build-up", "Morning peak", "Daytime", "Evening", "Late")
KINDS = ("PS", "PE", "IN", "NE", "NW", "TT")
# Internet consulting has its own agents. Every other type shares the general agents.
POOLS = ("General", "Internet")
POOL_OF = tuple(int(kind == "IN") for kind in KINDS)
GROUPS = ("work", "fri", "sat")
SPLITS = ("fit", "validation", "test")
CUTS = (60, 120)
MIN_SERVICE = 10        # seconds, the Lecture 4 screen for the duration fit
MIN_FIT = 30            # services needed for a separate lognormal fit
MIN_WAITING = 600       # seconds of recorded waiting needed to estimate a half-hour's capacity
SPARE_LEVEL = 0.95      # busy-agent quantile taken as available while nobody waits
BOOTSTRAPS = 200
BOOTSTRAP_SEED = 2060
CHOSEN = "byPeriod/three/fifo/waiting"   # call lengths / patience / queue order / capacity


def group(day):
    return {4: "fri", 5: "sat"}.get(day.weekday(), "work")


def split(day):
    if day.month == 12:
        return "test"
    return "fit" if day.day <= 14 else "validation"


def epoch(second):
    return bisect_right(EDGES, second % DAY) - 1


def waiting_evidence(requests):
    events = [0, 0, 0]
    exposure = [0, 0, 0]
    contributors = [0, 0, 0]
    for _, _, _, served, wait, _ in requests:
        if served is None:
            continue
        for j, (lo, hi) in enumerate(((0, 60), (60, 120), (120, math.inf))):
            time = max(0, min(wait, hi) - lo)
            exposure[j] += time
            if time or (not served and lo <= wait < hi):
                contributors[j] += 1
        if not served:
            events[bisect_right(CUTS, wait)] += 1
    return events, exposure, contributors


def sweep(busy_changes, waiting_changes, bins):
    """Follow the agents on calls and the callers waiting through every half-hour.

    Return, for each half-hour, the seconds spent at each busy-agent count, the
    seconds with at least one caller waiting, and the agent-seconds on calls
    during that waiting time.
    """
    occupancy = [Counter() for _ in range(bins)]
    waiting = [[0, 0] for _ in range(bins)]
    busy = queued = clock = 0
    for time in sorted(set(busy_changes) | set(waiting_changes)) + [bins * BIN]:
        while clock < min(time, bins * BIN):
            index = clock // BIN
            step = min(time, (index + 1) * BIN) - clock
            occupancy[index][busy] += step
            if queued > 0:
                waiting[index][0] += step
                waiting[index][1] += busy * step
            clock += step
        busy += busy_changes.get(time, 0)
        queued += waiting_changes.get(time, 0)
    return occupancy, waiting


def read_months():
    dates = [FIRST + timedelta(days=i) for i in range(61)]
    days = {d: {"date": d, "requests": [], "agents": [], "bins": []} for d in dates}
    intervals = [defaultdict(list) for _ in POOLS]
    waiting_changes = [Counter() for _ in POOLS]
    for month, name in ((11, "November1999.txt"), (12, "December1999.txt")):
        source = ROOT / "data" / "raw" / name
        present = set()
        with source.open(encoding="latin-1", newline="") as file:
            reader = csv.DictReader(file, delimiter="\t")
            if reader.fieldnames != EXPECTED_COLUMNS:
                raise ValueError(f"Unexpected columns in {source.name}")
            for row in reader:
                day = datetime.strptime(row["date"].strip(), "%y%m%d").date()
                present.add(day)
                outcome = row["outcome"].strip()
                if outcome == "PHANTOM":
                    continue
                if outcome not in {"AGENT", "HANG"}:
                    raise ValueError(f"Unknown outcome on line {reader.line_num}")
                entry = clock_seconds(row["vru_entry"])
                base = (day - FIRST).days * DAY
                qs, qe, ss, se = (clock_seconds(row[k]) for k in
                                  ("q_start", "q_exit", "ser_start", "ser_exit"))
                wait, duration = int(row["q_time"]), int(row["ser_time"])
                # A zero clock is usually the source's missing-stage code. A positive
                # duration and matching exit can identify a genuine midnight start.
                queued = bool(qs or (wait > 0 and qe == wait % DAY))
                served = outcome == "AGENT" and bool(ss or (duration > 0 and se == duration % DAY))
                if queued and (wait < 0 or (qe - qs) % DAY != wait):
                    raise ValueError(f"Inconsistent queue time on line {reader.line_num}")
                if served and (duration < 0 or (se - ss) % DAY != duration):
                    raise ValueError(f"Inconsistent service time on line {reader.line_num}")
                kind = KINDS.index(row["type"].strip())
                pool = POOL_OF[kind]
                # The date is the VRU-entry date. A stage just after midnight
                # belongs to the next calendar day when the call entered late.
                if served and duration > 0:
                    start = base + ss + (DAY if entry - ss > DAY // 2 else 0)
                    agent = row["server"].strip()
                    if agent.upper() not in {"", "NO_SERVER"}:
                        intervals[pool][agent].append((start, start + duration))
                if queued and wait > 0:
                    start = base + qs + (DAY if entry - qs > DAY // 2 else 0)
                    waiting_changes[pool][start] += 1
                    waiting_changes[pool][start + wait] -= 1
                if not (queued or served):
                    continue
                clock = qs if queued else ss
                request_day = day + timedelta(days=int(entry - clock > DAY // 2))
                known = served if served or outcome == "HANG" else None
                if request_day in days:
                    days[request_day]["requests"].append(
                        (clock, kind, int(row["priority"]) == 2, known, wait, duration if served else 0))
                    days[request_day]["agents"].append(row["server"].strip() if served else "")
        if present != {d for d in dates if d.month == month}:
            raise ValueError(f"Incomplete calendar coverage in {source.name}")

    # How separate are the two pools? Count agents by the calls they took on the fit dates.
    fit_end = sum(split(d) == "fit" for d in dates) * DAY
    took = [{agent: sum(start < fit_end for start, _ in calls) for agent, calls in pool.items()} for pool in intervals]
    dedicated = [agent for agent, n in took[1].items() if n and not took[0].get(agent)]
    pools = {"internetOnlyAgents": len(dedicated),
             "internetShare": round(100 * sum(took[1][agent] for agent in dedicated) / sum(took[1].values()), 1)}
    per_day = DAY // BIN
    activity = []
    for pool in range(len(POOLS)):
        # Merge an agent's overlapping service intervals before counting concurrency.
        busy_changes = Counter()
        for calls in intervals[pool].values():
            left = right = None
            for start, end in sorted(calls):
                if right is None or start > right:
                    if right is not None:
                        busy_changes[left] += 1
                        busy_changes[right] -= 1
                    left, right = start, end
                else:
                    right = max(right, end)
            busy_changes[left] += 1
            busy_changes[right] -= 1
        activity.append(sweep(busy_changes, waiting_changes[pool], len(dates) * per_day))
    for i, day in enumerate(days.values()):
        order = sorted(range(len(day["requests"])), key=lambda j: day["requests"][j][0])
        day["requests"] = [day["requests"][j] for j in order]
        day["agents"] = [day["agents"][j] for j in order]
        # bins[pool][half-hour] = (seconds at each busy count, waiting seconds, busy agent-seconds while waiting)
        day["bins"] = [[(occupancy[i * per_day + b], *waiting[i * per_day + b]) for b in range(per_day)]
                       for occupancy, waiting in activity]
    return list(days.values()), pools


def write_replay_days(days):
    """Write each date's calls for the local queue viewer, with agents reduced to seat numbers.

    A seat number orders the agents of one pool by their first call of that
    date. It identifies nobody across dates. The file still holds one row per
    call, so it stays in the Git-ignored private folder.
    """
    PRIVATE.mkdir(exist_ok=True)
    payload = {}
    for day in days:
        seats = [{}, {}]
        calls = []
        for (clock, kind, high, known, wait, duration), agent in zip(day["requests"], day["agents"], strict=True):
            seat = -1
            if duration and agent.upper() not in {"", "NO_SERVER"}:
                seat = seats[POOL_OF[kind]].setdefault(agent, len(seats[POOL_OF[kind]]))
            outcome = -1 if known is None else int(known)
            calls.append([clock, kind, int(high), wait, outcome, duration, seat])
        # Seats follow the order of service starts, which can differ from request order.
        for pool in range(len(POOLS)):
            first = {}
            for clock, kind, _, wait, _, duration, seat in calls:
                if seat >= 0 and POOL_OF[kind] == pool:
                    first[seat] = min(first.get(seat, math.inf), clock + wait)
            rank = {seat: i for i, seat in enumerate(sorted(first, key=first.get))}
            for call in calls:
                if call[6] >= 0 and POOL_OF[call[1]] == pool:
                    call[6] = rank[call[6]]
        payload[day["date"].isoformat()] = {"group": group(day["date"]), "split": split(day["date"]), "calls": calls}
    text = "window.RECORDED_DAYS=" + json.dumps(payload, separators=(",", ":")) + ";\n"
    (PRIVATE / "lecture6_days.js").write_text(text)


def lognormal(durations):
    average = stats.mean(durations)
    variance = math.log1p(stats.pvariance(durations) / average**2)
    return [math.log(average) - variance / 2, math.sqrt(variance)]


def quantile(seconds_by_count, level):
    total = sum(seconds_by_count.values())
    running = 0
    for count in sorted(seconds_by_count):
        running += seconds_by_count[count]
        if running >= level * total:
            return count
    return 0


def capacity_profiles(members):
    """Estimate agents available in each half-hour from recorded activity.

    While callers wait, every available agent is on a call, so the busy count
    measures capacity. While nobody waits, the log gives only a lower bound.
    """
    profiles = {"mixed": [], "waiting": [], "peak": []}
    for pool in range(len(POOLS)):
        rows = {key: [] for key in profiles}
        for b in range(DAY // BIN):
            cells = [day["bins"][pool][b] for day in members]
            peaks = [max(count for count, seconds in cell[0].items() if seconds) for cell in cells]
            waited = sum(cell[1] for cell in cells)
            if waited >= MIN_WAITING:
                while_waiting = sum(cell[2] for cell in cells) / waited
                share = waited / (BIN * len(cells))
                spare = max(while_waiting, stats.mean(quantile(cell[0], SPARE_LEVEL) for cell in cells))
                mixed = share * while_waiting + (1 - share) * spare
            else:
                # Too little waiting to identify capacity. Use the level the agents reached.
                while_waiting = mixed = stats.mean(peaks)
            rows["waiting"].append(round(while_waiting, 2))
            rows["mixed"].append(round(mixed, 2))
            rows["peak"].append(stats.median(peaks))
        for key, row in rows.items():
            profiles[key].append(row)
    return profiles


def fit_model(training):
    """Fit every input from the given training dates. A date can appear more than once."""
    requests = [call for day in training for call in day["requests"]]
    services = [(epoch(t), kind, duration) for t, kind, _, _, _, duration in requests
                if duration >= MIN_SERVICE]
    pooled = lognormal([s[2] for s in services])
    by_type, by_period = [], []
    for kind in range(len(KINDS)):
        durations = [s[2] for s in services if s[1] == kind]
        by_type.append(lognormal(durations) if len(durations) >= MIN_FIT else pooled)
    for pool in range(len(POOLS)):
        members = [s for s in services if POOL_OF[s[1]] == pool]
        whole = lognormal([s[2] for s in members]) if len(members) >= MIN_FIT else pooled
        row = []
        for period in range(len(EPOCHS)):
            durations = [s[2] for s in members if s[0] == period]
            row.append(lognormal(durations) if len(durations) >= MIN_FIT else whole)
        by_period.append(row)
    events, seconds, _ = waiting_evidence(requests)
    model = {"edges": EDGES, "epochs": EPOCHS, "types": KINDS, "pools": POOLS, "poolOf": POOL_OF,
             "bin": BIN, "service": {"pooled": pooled, "byType": by_type, "byPeriod": by_period},
             "constant": sum(events) / sum(seconds),
             "three": [n / t for n, t in zip(events, seconds, strict=True)], "groups": {}}
    for key in GROUPS:
        members = [day for day in training if group(day["date"]) == key]
        if not members:
            continue
        totals = [len(day["requests"]) for day in members]
        average = stats.mean(totals)
        dispersion = max(0, (stats.variance(totals) - average) / average**2)
        counts = [Counter() for _ in EPOCHS]
        for day in members:
            for time, kind, high, *_ in day["requests"]:
                counts[epoch(time)][2 * kind + int(high)] += 1
        model["groups"][key] = {
            "days": len(members),
            "meanCounts": [sum(c.values()) / len(members) for c in counts],
            "dispersion": dispersion,
            "marks": [list(sorted(c.items())) for c in counts],
            "capacity": capacity_profiles(members),
        }
    return model


def bootstrap_models(training):
    """Refit the working-day model on whole training dates drawn with replacement."""
    working = [day for day in training if group(day["date"]) == "work"]
    rng = random.Random(BOOTSTRAP_SEED)
    return [fit_model(rng.choices(working, k=len(working))) for _ in range(BOOTSTRAPS)]


def evidence(days, period, model):
    all_day = period == len(EPOCHS)
    counts = []
    requests = []
    width = DAY if all_day else EDGES[period + 1] - EDGES[period]
    first, last = (0, DAY // BIN) if all_day else (EDGES[period] // BIN, EDGES[period + 1] // BIN)
    for day in days:
        calls = [c for c in day["requests"] if all_day or epoch(c[0]) == period]
        counts.append(len(calls))
        requests.extend(calls)
    pools = []
    for pool in range(len(POOLS)):
        occupancy = Counter()
        waited = busy_waiting = 0
        peaks = []
        for day in days:
            cells = day["bins"][pool][first:last]
            for seconds_by_count, seconds, agent_seconds in cells:
                occupancy.update(seconds_by_count)
                waited += seconds
                busy_waiting += agent_seconds
            peaks.append(max(count for cell in cells for count, seconds in cell[0].items() if seconds))
        clock = width * len(days)
        pools.append({"busy": sum(n * t for n, t in occupancy.items()) / clock,
                      "whileWaiting": busy_waiting / waited if waited >= MIN_WAITING else None,
                      "waitingShare": 100 * waited / clock,
                      "peakRange": [min(peaks), max(peaks)],
                      "busyShare": [100 * occupancy[n] / clock for n in range(max(occupancy) + 1)]})
    known = [c for c in requests if c[3] is not None]
    served = [c for c in known if c[3]]
    events, exposure, contributors = waiting_evidence(requests)
    observed = [100 * sum(c[3] and c[4] <= 60 for c in known) / len(known) if len(known) >= 5 else None,
                100 * (len(known) - len(served)) / len(known) if len(known) >= 5 else None,
                stats.mean(c[4] for c in served) if len(served) >= 5 else None]
    for high in (False, True):
        members = [c for c in known if c[2] == high]
        observed.append(100 * sum(c[3] and c[4] <= 60 for c in members) / len(members)
                        if len(members) >= 5 else None)
    services = [c for c in requests if c[5] >= MIN_SERVICE]
    service_check = None
    if len(services) >= 5:
        fits = model["service"]
        forecasts = {}
        for name in ("pooled", "byType", "byPeriod"):
            mean_seconds = long_share = 0
            for time, kind, *_ in services:
                mu, sigma = {"pooled": fits["pooled"], "byType": fits["byType"][kind],
                             "byPeriod": fits["byPeriod"][POOL_OF[kind]][epoch(time)]}[name]
                mean_seconds += math.exp(mu + sigma**2 / 2)
                long_share += math.erfc((math.log(600) - mu) / (sigma * math.sqrt(2))) / 2
            forecasts[name] = [mean_seconds / len(services), 100 * long_share / len(services)]
        service_check = {"observed": [stats.mean(s[5] for s in services),
                                      100 * sum(s[5] > 600 for s in services) / len(services)],
                         "fitted": forecasts}
    return {"requests": sum(counts), "known": len(known), "served": len(served), "services": len(services),
            "countMean": stats.mean(counts), "countSD": stats.stdev(counts),
            "pools": pools, "observed": observed, "service": service_check,
            "hazard": [60 * n / t if t and count >= 5 else None
                       for n, t, count in zip(events, exposure, contributors, strict=True)]}


def period_error(report, replays, key, part, key_group="work"):
    """Mean absolute gap in the share served within a minute, weighted by known requests."""
    weight = total = 0
    for observed, replayed in zip(report[part][key_group]["epochs"][:len(EPOCHS)], replays[key][part][key_group]):
        if observed["observed"][0] is None or replayed[0] is None:
            continue
        weight += observed["known"]
        total += observed["known"] * abs(replayed[0] - observed["observed"][0])
    return total / weight


def render(template, output, replacements):
    page = (PAGES / template).read_text()
    for marker, content in replacements.items():
        if page.count(marker) != 1:
            raise ValueError(f"Expected one {marker} in {template}")
        page = page.replace(marker, content)
    (PAGES / output).write_text(page)


def build():
    tests = subprocess.run(["node", str(ROOT / "data" / "test_lecture6_queue.cjs")], text=True, capture_output=True)
    if tests.returncode:
        raise RuntimeError(tests.stderr)
    days, pools = read_months()
    write_replay_days(days)
    training = [day for day in days if split(day["date"]) == "fit"]
    model = fit_model(training)
    report = {}
    for part in SPLITS:
        report[part] = {}
        for key in GROUPS:
            selected = [d for d in days if split(d["date"]) == part and group(d["date"]) == key]
            report[part][key] = {"n": len(selected),
                                 "epochs": [evidence(selected, i, model) for i in range(len(EPOCHS) + 1)]}
    daily = []
    for day in days:
        counts = [0] * (len(EPOCHS) + 1)
        timely = [0] * len(counts)
        for t, _, _, served, wait, _ in day["requests"]:
            if served is None:
                continue
            for index in (epoch(t), len(EPOCHS)):
                counts[index] += 1
                timely[index] += served and wait <= 60
        daily.append({"date": day["date"].isoformat(), "group": group(day["date"]), "split": split(day["date"]),
                      "timely": [round(100 * n / k, 2) if k >= 5 else None for n, k in zip(timely, counts)]})
    # Event-level inputs go only through a local pipe to the shared queue engine.
    # The generated pages embed fitted parameters and group summaries.
    local_days = [{"split": split(d["date"]), "group": group(d["date"]),
                   "calls": [[t, k, high, served is not None, duration]
                             for t, k, high, served, _, duration in d["requests"]]}
                  for d in days]
    # Each bootstrap refit keeps only what the working-day experiment reads.
    refits = [{"service": m["service"], "constant": m["constant"], "three": m["three"],
               "work": m["groups"]["work"]} for m in bootstrap_models(training)]
    # December calls ran longer than the fit predicted. The ratio of the mean
    # retained durations on working days defines the longer-call scenario.
    whole_day = len(EPOCHS)
    mean_service = {part: report[part]["work"]["epochs"][whole_day]["service"]["observed"][0] for part in SPLITS}
    drift = round(mean_service["test"] / mean_service["fit"], 2)
    packed = lambda value: json.dumps(value, separators=(",", ":"), allow_nan=False)
    engine = subprocess.run(["node", str(ROOT / "data" / "replay_lecture6.cjs")],
                            input=packed({"model": model, "days": local_days, "refits": refits, "drift": drift}),
                            text=True, capture_output=True)
    if engine.returncode:
        raise RuntimeError(engine.stderr)
    results = json.loads(engine.stdout)
    decision = results.pop("decision")
    # Both pages state that the later-November comparison selects the chosen model.
    # Stop the build if the records no longer support that sentence.
    forecasts = [key for key in results["replays"] if not key.startswith("recorded/")]
    errors = {key: period_error(report, results["replays"], key, "validation") for key in forecasts}
    if errors[CHOSEN] > min(errors.values()) + 0.1:
        raise RuntimeError(f"{min(errors, key=errors.get)} now fits 15–30 November better than {CHOSEN}")
    # The decision page quotes the working-day checks of the chosen model and its spare-capacity variant.
    def replayed(service, capacity, part):
        _, patience, order, _ = CHOSEN.split("/")
        return [row[:2] for row in results["replays"][f"{service}/{patience}/{order}/{capacity}"][part]["work"]]

    def daily_gaps(part):
        """Replay minus record for the whole-day share served within a minute, one value per working date."""
        return [replay[whole_day] - day["timely"][whole_day]
                for day, replay in zip(daily, results["perDate"][CHOSEN], strict=True)
                if day["split"] == part and day["group"] == "work"]

    decision["check"] = {
        part: {"days": report[part]["work"]["n"],
               "dailyError": round(stats.mean(map(abs, daily_gaps(part))), 1),
               "dailyAbove": sum(gap > 0 for gap in daily_gaps(part)),
               "meanService": round(mean_service[part], 1),
               "observed": [e["observed"][:2] for e in report[part]["work"]["epochs"]],
               "forecast": replayed("byPeriod", "waiting", part),
               "recorded": replayed("recorded", "waiting", part),
               "forecastSpare": replayed("byPeriod", "mixed", part),
               "recordedSpare": replayed("recorded", "mixed", part)}
        for part in SPLITS}
    shared = {"__STYLES__": (PAGES / "src" / "lecture6.css").read_text(),
              "__COMMON__": (PAGES / "src" / "common.js").read_text(), "__MODEL__": packed(model)}
    render("lecture6.template.html", "lecture6.html",
           {**shared, "__REPORT__": packed({"periods": report, "daily": daily, "pools": pools, **results}),
            "__FIT__": (PAGES / "src" / "fit.js").read_text()})
    render("lecture6_queue.template.html", "lecture6_queue.html",
           {**shared, "__QUEUE__": (PAGES / "src" / "queue.js").read_text(),
            "__VIEWER__": (PAGES / "src" / "viewer.js").read_text()})
    render("lecture6_simulation.template.html", "lecture6_simulation.html",
           {**shared, "__DECISION__": packed(decision),
            "__QUEUE__": (PAGES / "src" / "queue.js").read_text(),
            "__EXPERIMENT__": (PAGES / "src" / "experiment.js").read_text()})


if __name__ == "__main__":
    build()
