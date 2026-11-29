# Walk-in dental clinic: data guide

`dentist_clinic_log.csv` records eight weeks of a walk-in dental clinic, Monday to Friday: 40 clinic days and 1,373 patients, one row per patient. The data are synthetic. They were generated for this course from a model of a clinic, so they contain no personal records and may be shared freely. The model and its parameters are not part of the course materials.

## How the clinic works

- The clinic opens at 08:00 and takes new patients until 15:30. It stays open until every patient of the day has left.
- There are three treatment rooms and one dentist.
- A patient registers and waits in the waiting room. When a room is free, an assistant calls a patient in and prepares them.
- When the preparation is done, the patient waits in the chair until the dentist is free. The dentist then treats the patient.
- After the treatment the patient leaves and the room is cleaned before the next patient can enter. The cleaning is not recorded.
- A patient who waits too long in the waiting room may leave without treatment. Once in a room, nobody leaves.
- Registration flags patients who report acute pain as urgent. The log does not say how the clinic uses this flag.

## Columns

All times are in minutes after 08:00 on that day, rounded to 0.01 minutes. A blank means the stage was not reached.

| Column | Meaning |
| --- | --- |
| `day` | Clinic day, 1 to 40 |
| `weekday` | `Mon` to `Fri` |
| `patient` | Patient number within the day, in order of arrival |
| `arrival` | Registration at the front desk |
| `urgent` | `1` if flagged urgent at registration, otherwise `0` |
| `room_entry` | Called from the waiting room into a treatment room |
| `room` | Treatment room, 1 to 3 |
| `ready` | Preparation finished; the patient waits for the dentist |
| `treatment_start` | The dentist starts the treatment |
| `treatment_end` | The treatment ends and the patient leaves the room |
| `left_at` | The patient left the waiting room without treatment |

Every patient has either the four room and treatment times or a `left_at` time, never both. For a treated patient, `arrival ≤ room_entry ≤ ready ≤ treatment_start ≤ treatment_end`.

## Stages

| Stage | From | To |
| --- | --- | --- |
| Waiting room | `arrival` | `room_entry`, or `left_at` for a patient who left |
| Preparation | `room_entry` | `ready` |
| Chair wait | `ready` | `treatment_start` |
| Treatment | `treatment_start` | `treatment_end` |

The manager's 5-minute target refers to the waiting-room stage.

## Suggested split

| Days | Weeks | Use |
| --- | --- | --- |
| 1–20 | 1–4 | Fit every input |
| 21–30 | 5–6 | Compare model choices |
| 31–40 | 7–8 | Final check of the frozen model |

The starter notebook is [project_dentist_clinic.ipynb](../notebooks/project_dentist_clinic.ipynb).
