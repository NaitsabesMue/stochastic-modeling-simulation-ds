# AnonymousBank teaching extract

Start with the student-facing [AnonymousBank data guide](anonymousbank_data_guide.md) for the call journey, definitions of VRU and each outcome, all 17 raw fields, a redacted raw-data example, and the limits of the Week 1 extract. This file documents how the public aggregate was built and checked.

Week 1 uses [`anonymousbank_nov1999_arrivals_15min.csv`](anonymousbank_nov1999_arrivals_15min.csv), an aggregate made from the November 1999 file in the [Technion SEE Lab AnonymousBank archive](https://seelab.net.technion.ac.il/data/). The [source documentation](https://see-center.iem.technion.ac.il/databases/AnonymousBank/Data/AnonymousBank.pdf) describes the 17 fields in each call record. The archive includes caller and agent identifiers; the teaching extract contains only `date`, local `time` (start of a 15-minute interval), and `entries` (number of records in that interval). It contains no call, customer, or agent identifiers.

The extract counts **VRU entries**, not arrivals to an agent queue. It includes records with outcome `AGENT` or `HANG` and excludes `PHANTOM`, as the source documentation recommends. Zero-count intervals are present. The November source file has 41,019 records: 297 `PHANTOM` records were excluded, leaving 40,722 entries in 2,880 intervals. Keep this distinction when asking staffing questions: these counts alone do not give service times, queue arrivals, abandonment behavior, or the effect of adding an agent.

## Rebuild and verify

1. Download `AnonymousBank.rar` from the [official data directory](https://see-center.iem.technion.ac.il/databases/AnonymousBank/Data/) into ignored `data/raw/`.
2. Extract the RAR archive into `data/raw/`. On this machine, `bsdtar -xf data/raw/AnonymousBank.rar -C data/raw` produced twelve `*1999.txt` files.
3. Run `python3 data/build_anonymousbank_week01.py` from the repository root. It validates the November column names, dates, times, and outcomes and rewrites the aggregate deterministically.

The downloaded archive used for this build has SHA-256 `110527823a296e3163566f5d10d687e13859c60d963fd403d4623d89c7cadc4b`; the generated CSV has SHA-256 `2b7a5ab4fd46a91e5755dd965554b2d3a3f2885254b911f20fbc1206fbcd612c`.

We checked all twelve extracted files for tab-separated field counts, and checked dates and VRU-entry times on the rows with the expected 17 fields. November has no malformed rows; 12 rows across August, July, September, and October have extra tab fields and need a documented repair before those months are used. The [call-center study by Brown and coauthors](https://aviman.technion.ac.il/files/References/JASA_callcenter.pdf) also documents spuriously short agent-service records, especially before November. Week 1 uses only arrival counts, so it does **not** delete short-service calls. Service-time cleaning must be specified when that variable is modeled later.

## Week 4 service duration summary

The [morning service summary](anonymousbank_nov1999_morning_service_summary.json) comes from the same Technion SEE Lab AnonymousBank November file. It pools all service categories with outcome `AGENT` and a service start from 09:00 inclusive to 11:00 exclusive, on Sunday–Thursday. It uses the full `ser_time` in seconds, even when service ends after 11:00. Times are parsed numerically because the hour may have one digit. Selected durations agree with the difference between the recorded end and start times.

| November dates | Use | Selected | Below 10 s | Retained |
| --- | --- | ---: | ---: | ---: |
| 1–14 | Fit | 2,544 | 14 | 2,530 |
| 15–30 | Check | 2,528 | 14 | 2,514 |

Slide 6 applies the same selection before screening to January1999.txt and November1999.txt. In January, 163 of 3,631 selected services lasted under 10 seconds (4.49%). In November, 28 of 5,072 did (0.55%). These figures describe the selected morning services. The explanation for many very short records comes from the bank manager's investigation, reported by Brown et al. (§4.1). The January records are used only for this comparison.

The first bin counts all durations below 10 seconds, including zero. The teaching fit screens these out because some very short services came from agents hanging up. The threshold is a screening choice that can also exclude valid brief calls. The top bin keeps all durations at least 1,800 seconds. Each bin includes its lower edge and excludes the next edge. The two sums over retained services are the sum of durations in seconds and the sum of squared durations in seconds squared. They allow exact calculation of the empirical mean and variance from the aggregate. There are no individual records, identifiers, dates per call, or timestamps in this summary. See [Brown et al. (2005), §4](https://faculty.wharton.upenn.edu/wp-content/uploads/2012/04/Brown-etal-CCdata.pdf) for the documented recording issue and the published analysis.

For each set of dates, `service_groups` separates regular banking (`PS` and `PE`) from all other services. Each group contains four totals for services retained after screening. `retained_count` and `service_seconds` count all retained services and their full duration. `long_count` and `long_seconds` count services at least 600 seconds long and sum their full duration. For example, a 700-second service adds all 700 seconds to both duration sums. These totals let students compare a share of calls with a share of recorded agent work. They pool days and contain no individual records or staffing rosters.

To rebuild, place the official November file in ignored `data/raw/` as above and run `python3 data/build_anonymousbank_week04.py` from the repository root. The JSON SHA-256 is `6ec91f03293fe789b20faa6194333f74957ee00e274b801e78bfd2627b399c0a`. The Week 4 lab runs with this summary and the Week 1 arrival extract alone.

## Lecture 5 original morning records

The Lecture 5 notebook reads the original tab-separated November records on your computer. Download and extract the official Technion SEE Lab archive as described in steps 1 and 2 under [Rebuild and verify](#rebuild-and-verify). The notebook expects `data/raw/November1999.txt` inside the course repository. That directory is Git ignored. Keep the original file and any notebook output showing individual calls local.

Use Sunday–Thursday requests from 09:00 inclusive to 11:00 exclusive. Each request keeps its recorded time to the second. Use the queue start for calls that joined the queue. Use the service start and zero wait for served calls with no recorded queue start. Exclude source-marked `PHANTOM` records and calls that left before reaching the queue. The loader verifies recorded waiting times against the queue start and exit. It follows the outcomes of requests in the window even when the wait ends after 11:00.

Fit the arrival models on 1–14 November (10 mornings, 3,115 requests) and compare their predictions with 15–30 November (12 mornings, 3,584 requests). The earlier Model A uses the Week 3 and 4 generator. It fits the average rate and the Gamma multiplier variance from counts in the full 09:00–11:00 window, then uses exponential gaps at each simulated morning's rate.

Fit the exponential from differences between successive request times within each 09:00–11:00 window. The 3,105 complete gaps total 71,445 seconds, giving a fitted mean of 23.01 seconds. Compare the fixed fitted rate with the same rate multiplied by the earlier Gamma factor. Reuse the same arrival random draws for the exponential variants. Check complete gaps at whole-second resolution and the spread of total requests across mornings.

For Model B, draw a whole fit morning with replacement. From the same draw, build one path by spreading each 15-minute count uniformly within its interval and another by replaying the recorded times. Each pair has the same totals in each quarter-hour. Check the share of requests that arrive before selected clock times and each morning's busiest 60-second window. The busiest-minute check uses whole seconds for observations and simulated times.

Five fit-period requests have a recorded queue start and an `AGENT` label but a missing service start. Use their timestamps for the arrival study. Fit patience and summarize queue outcomes using the 3,110 fit-period requests with known outcomes, including 565 abandonments. Split waiting time across the rate intervals the caller reached. An abandonment at a boundary contributes an event to the interval starting there. Compare the candidates by log likelihood on the 3,581 requests with known outcomes on 15–30 November. The selected model has one rate in each of the first two minutes and a common rate from two minutes onward. See [Brown et al. (2005), Section 5](https://faculty.wharton.upenn.edu/wp-content/uploads/2012/04/Brown-etal-CCdata.pdf) for the censoring issue in this call centre.

The first queue comparison uses Model A for every patience rule. The two Model B paths share the same sampled mornings, service draws, and patience draws. The service-type comparison uses the timestamp version of Model B and takes each request's type from the same sampled record.

For the staffing comparison on the ten fit mornings, use the start and end of positive-duration calls with a recorded agent. Count the part of each service that falls between 09:00 and 11:00, including calls that started earlier. For each second, count each agent on a call once, including when their logged services overlap. There are 10–13 distinct recorded agents handling calls per morning. The daily peak ranges from 9 to 12 and exceeds nine on nine mornings. Across the ten windows, an average of 7.1 agents were on calls at any given time. These counts exclude 14 positive-duration service records with no agent recorded. Staffing records would also account for available idle agents.

Service modelling uses individual durations from the same selection as Lecture 4. Services start from 09:00 to before 11:00 and durations of at least 10 seconds contribute their full observed value. Compare a pooled lognormal fit with one fit for each recorded `type`. Fit on 1–14 November and check observed means by type on 15–30 November. December is reserved for the combined queue check in Lecture 6.

## Lecture 6 December check

The Python notebook follows the 09:00–11:00 Sunday–Thursday case from Lecture 5. Extract both `November1999.txt` and `December1999.txt` into `data/raw/` using the [download instructions](#rebuild-and-verify). The notebook uses 10 early-November mornings for the service and patience fits and 22 December mornings for the final queue check.

For the queue check and staffing experiment, draw from the 22 December mornings and replay all their recorded request times to the second. The 6,769 December requests supply arrival times. The 6,757 with known outcomes supply the observed outcome summaries and select the comparable simulated outcomes. Calculate each outcome per morning, then average across mornings. A request whose outcome is unknown still uses its recorded time in the simulation.

The date-by-date check uses nine agents and their recorded work at 09:00. Replay each of the 22 mornings 40 times with fresh service and patience draws. Compare its mean simulated share served within a minute with the share recorded on that date.

For the 09:00 check, use recorded service intervals and agent identifiers locally to count each agent once. For each agent already busy at 09:00, the simulator delays their first availability until the latest end of their calls in progress. The data reader returns remaining service times and activity counts. A separate check counts callers who had joined before 09:00 and were still waiting just after 09:00. The staffing experiment holds one common queue and compares starting with all agents free with starting with the recorded calls already in progress. The log shows how many agents were busy at the same time. An availability roster would also include idle agents.

Compare eight, nine and ten agents using matched arrivals, service draws and patience draws. Start all three queues with agents free so eight can be compared on every date. The comparison of nine and ten also runs with the recorded work at 09:00. The service-time sensitivity multiplies each sampled service duration by the ratio of the December and November means for the same selection of services. December informs that sensitivity. The original November-fitted scenario supplies the held-out check.

### Full-day dashboards

| 1999 dates | Use | Sun–Thu | Fridays | Saturdays |
| --- | --- | ---: | ---: | ---: |
| 1–14 November | Fit every input parameter and construct the reference staffing profiles | 10 | 2 | 2 |
| 15–30 November | Compare alternative assumptions with the fitted parameters | 12 | 2 | 2 |
| 1–31 December | Test a selected model on later records | 22 | 5 | 4 |

Lecture 1 estimated one exploratory rate from all 30 November days of phone-menu entries. The split above began with the Lecture 2 comparisons. The full-day dashboards use requests for an agent, from queue entry or direct service. Each request belongs to the calendar date and period when it reached that stage. Calls that cross midnight can finish on the following date.

The seven Lecture 2 periods begin at 00:00, 07:00, 08:00, 09:00, 11:00, 17:00 and 23:00. Fit one arrival rate per day type and period by dividing the number of requests by the observed time. The optional Gamma multiplier has mean one. Its variance is the positive part of (sample variance of daily counts − mean daily count) divided by the squared mean. Fit the abandonment rates across all training hours. A served caller contributes exposure up to service start. An abandonment contributes exposure and one event.

Service fits use recorded durations of at least 10 seconds, assigned to the period of the request. The page compares one lognormal for all calls, one per call type, and one per period and agent pool. A group with fewer than 30 retained services takes the fit of its pool. Mean durations differ by time of day, from about two minutes in the last hour of the day to more than three in the morning peak.

Internet consulting has its own agents. On the fit dates, ten agents took internet calls only and handled 97% of them. The model gives internet calls a separate pool and line. All other call types share the general agents.

**Capacity.** The log has no roster. Agent activity comes from the union of each identified agent’s service intervals within a pool, including calls shorter than 10 seconds. A second timeline counts the callers waiting. While at least one caller waits, every available agent must be on a call, so the number busy at those moments measures capacity. For each day type, pool and half-hour, the builder takes the time-weighted mean number busy while a caller waits, pooled over the training dates. A half-hour with less than ten minutes of recorded waiting takes the mean of the daily peaks. A fractional level such as 7.3 keeps seven agents for the half-hour and an eighth for its first nine minutes. Two alternatives are kept for comparison. The spare variant keeps that level while callers wait and, for the rest of the half-hour, uses the 95th percentile of the busy count, averaged over training dates. The peak variant uses the median daily peak.

**Model fit.** The page scores the arrival generator against later counts and their variation. To check the queue, it replays the recorded request times, types and priorities of both months with 12 sets of patience and service draws. One replay gives each served caller the recorded call length, which isolates capacity, patience and the queue rule. The others draw call lengths from a November fit. Callers who abandoned have no recorded length and take a draw from the fit by period. Requests carry over across period and date boundaries, and the replay starts empty on 1 November. Outcome shares pool known requests, and mean served wait weights each served request equally. The period error is the mean absolute gap in the share served within a minute over the seven periods, weighted by requests with known outcomes. The notebook’s morning comparison gives each date equal weight. The dashboard withholds outcome summaries based on fewer than five relevant observations. [Model fit](../dashboards/lecture6.html)

Among the models that forecast call lengths, the lowest period error on the Sunday–Thursday dates of 15–30 November selects the chosen model: call lengths by period and pool, three abandonment rates, first come first served, and capacity from the busy count while callers wait. The builder stops if another candidate fits those dates better by more than 0.1 points. December then tests the frozen model.

**Staffing decision.** The page covers Sunday–Thursday, which has ten training dates. A simulated day starts empty at midnight, draws continuous arrival times, joint call-type and priority marks, service durations and patience from the early-November fit, and follows every caller to an outcome. A plan adds or removes general agents by period. An agent on a call when capacity falls finishes that call. Every option runs on the same simulated days. [Staffing decision](../dashboards/lecture6_simulation.html)

The page separates three sources of uncertainty.

- **Simulation.** The Monte Carlo interval is the mean paired difference ± 1.96 standard errors across simulated days.
- **Estimation.** The builder draws ten training dates with replacement 200 times, refits arrivals, call lengths, patience and capacity each time, and simulates 60 days per refit with the same random numbers. The interval spans the 2.5th to 97.5th percentile of the refits.
- **Model.** Four scenarios cross two capacity estimates, with and without spare agents, with two call lengths, the November fit and the same lengths multiplied by the ratio of the December and early-November mean durations on working days. No probability attaches to a scenario.

The decision rules read the required staffing from simulations that shift the general agents by −2 to +4 in every staffed period. The paired experiment at the bottom runs any mix of changes directly.

**Queue viewer.** The viewer animates one day: the waiting lines, the agents on calls and the callers who hang up, with a timeline of both through the day. From the repository alone it shows simulated Sunday–Thursday days. The builder also writes `data/private/lecture6_days.js`, which holds each request’s time, type, priority, wait, outcome and call length for both months. Agent names are replaced by seat numbers that restart on every date. That file has one row per call, so it stays in the Git-ignored private folder and must never be committed or shared. With it, the viewer replays any recorded date beside the model given the same requests. In the records an agent counts as present from the first call of the day to the end of the last. [Queue viewer](../dashboards/lecture6_queue.html)

Open any of the HTML files locally in a browser. The embedded data contain aggregate measurements and fitted parameters. To rebuild the pages, install Node.js 18 or newer and run `python3 data/build_lecture6_dashboard.py` with Python 3.10 or newer and the two original months in `data/raw/`. The build takes about 80 seconds. It first runs the hand-traced checks of the queue engine in `data/test_lecture6_queue.cjs`, then passes the event times to the browser’s queue algorithm through a local process and embeds its aggregate results in the fit and decision pages.
