"""Read local AnonymousBank records for a morning queue experiment."""

import csv
from datetime import datetime
from pathlib import Path
from typing import NamedTuple

from build_anonymousbank_week01 import EXPECTED_COLUMNS


MORNING_START = 9 * 3600
MORNING_END = 11 * 3600
MORNING_SECONDS = MORNING_END - MORNING_START


class AgentRequest(NamedTuple):
    arrival: int
    wait: int
    served: bool | None
    service_type: str


class PrioritizedRequest(NamedTuple):
    arrival: int
    wait: int
    served: bool | None
    service_type: str
    priority: int


class AgentService(NamedTuple):
    duration: int
    service_type: str


class MorningActivity(NamedTuple):
    remaining_service: tuple[int, ...]
    already_waiting: int
    peak_busy: int


def clock_seconds(clock):
    hour, minute, second = map(int, clock.split(":"))
    return hour * 3600 + minute * 60 + second


def load_mornings(raw_file: Path, *, with_priority=False):
    """Return requests in clock order and service records, grouped by date."""
    requests, services = {}, {}
    with raw_file.open(encoding="latin-1", newline="") as source:
        reader = csv.DictReader(source, delimiter="\t")
        if reader.fieldnames != EXPECTED_COLUMNS:
            raise ValueError("Unexpected AnonymousBank columns")
        for row in reader:
            if None in row or None in row.values():
                raise ValueError(f"Invalid field count on line {reader.line_num}")
            date = datetime.strptime(row["date"].strip(), "%y%m%d").date()
            if date.weekday() in (4, 5):  # Friday and Saturday
                continue
            day_requests = requests.setdefault(date, [])
            day_services = services.setdefault(date, [])

            outcome = row["outcome"].strip()
            if outcome == "PHANTOM":
                continue
            if outcome not in {"AGENT", "HANG"}:
                raise ValueError(f"Unexpected outcome on line {reader.line_num}")

            service_type = row["type"].strip()
            service_start = clock_seconds(row["ser_start"]) if outcome == "AGENT" else 0
            if MORNING_START <= service_start < MORNING_END:
                duration = int(row["ser_time"])
                service_exit = clock_seconds(row["ser_exit"])
                if duration < 0 or (service_exit - service_start) % 86_400 != duration:
                    raise ValueError(f"Inconsistent service duration on line {reader.line_num}")
                if duration >= 10:  # Same screening as in Lecture 4.
                    day_services.append(AgentService(duration, service_type))

            queue_start = clock_seconds(row["q_start"])
            request_time = queue_start or service_start
            if not MORNING_START <= request_time < MORNING_END:
                continue
            wait = int(row["q_time"])
            elapsed = clock_seconds(row["q_exit"]) - queue_start if queue_start else 0
            if wait < 0 or wait != elapsed:
                raise ValueError(f"Inconsistent queue duration on line {reader.line_num}")
            served = outcome == "AGENT"
            if served and not service_start:
                served = None
            request = (request_time - MORNING_START, wait, served, service_type)
            if with_priority:
                day_requests.append(PrioritizedRequest(*request, int(row["priority"])))
            else:
                day_requests.append(AgentRequest(*request))

    for calls in requests.values():
        calls.sort(key=lambda call: call.arrival)
    return requests, services


def load_morning_activity(raw_file: Path, days):
    """Summarize activity at 09:00 and through 11:00 without returning agent IDs."""
    remaining = {day: {} for day in days}
    waiting = dict.fromkeys(remaining, 0)
    busy = {day: {} for day in remaining}
    with raw_file.open(encoding="latin-1", newline="") as source:
        reader = csv.DictReader(source, delimiter="\t")
        if reader.fieldnames != EXPECTED_COLUMNS:
            raise ValueError("Unexpected AnonymousBank columns")
        for row in reader:
            day = datetime.strptime(row["date"].strip(), "%y%m%d").date()
            outcome = row["outcome"].strip()
            if day not in remaining or outcome not in {"AGENT", "HANG"}:
                continue

            queue_start = clock_seconds(row["q_start"])
            queue_exit = clock_seconds(row["q_exit"])
            if 0 < queue_start < MORNING_START < queue_exit:
                waiting[day] += 1

            agent = row["server"].strip()
            if outcome != "AGENT" or agent.upper() in {"", "NO_SERVER"}:
                continue
            start = clock_seconds(row["ser_start"])
            end = start + int(row["ser_time"])
            window_start = max(start, MORNING_START)
            window_end = min(end, MORNING_END)
            if not start or window_start >= window_end:
                continue
            if end % 86_400 != clock_seconds(row["ser_exit"]):
                raise ValueError(f"Inconsistent service duration on line {reader.line_num}")
            if start < MORNING_START:
                remaining[day][agent] = max(remaining[day].get(agent, 0), end - MORNING_START)

            # Mark each agent once per second, even where their recorded calls overlap.
            if agent not in busy[day]:
                busy[day][agent] = bytearray(MORNING_SECONDS)
            left = window_start - MORNING_START
            right = window_end - MORNING_START
            busy[day][agent][left:right] = b"\x01" * (right - left)

    return {
        day: MorningActivity(
            tuple(sorted(remaining[day].values())),
            waiting[day],
            max(map(sum, zip(*busy[day].values(), strict=True)), default=0),
        )
        for day in remaining
    }
