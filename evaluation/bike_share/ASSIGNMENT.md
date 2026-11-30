# Evaluation: one truck to keep bikes and docks available

**Thursday 3 December 2026, 14:10–16:55. Groups of up to three.**

## The question

A bike-share operator in Jersey City wants riders to find a bike when they start a trip and a free dock when they end one. It has one truck that moves bikes between stations. How should the operator use the truck to raise the service level, and how much does it gain?

The service level is the share of rental and return requests that succeed. Start with the 14 stations around Grove St PATH. If time allows, extend your answer to all stations.

## Data

- **Trips.** The official [Citi Bike Jersey City archive for September 2024](https://s3.amazonaws.com/tripdata/JC-202409-citibike-tripdata.csv.zip): one row per completed trip, with its start and end station and times. Place the zipped file next to the notebook, or in `data/raw/citibike/` inside the course repository. [System data](https://citibikenyc.com/system-data) · [Data use policy](https://citibikenyc.com/data-sharing-policy)
- **Input code.** `bike_inputs.py` loads the trips and gives, for each of the 201 stations, its name, its number of docks and its position. A dock is one place where a bike can be locked, so the docks are the most bikes a station can hold. Nine stations have no dock count. `CLUSTER` lists Grove St PATH and the 13 stations within 700 m of it in a straight line.
- **Dates.** Fit on 2–15 September. Check on 16–29 September.
- **Where to work.** In the course repository, copy this folder into `students/`, which Git ignores, and work there.
- The number of bikes at each station was never recorded.

## Assumptions

- A rental needs a bike at the station, otherwise it is missed. A return needs a free dock, otherwise it fails and the bike leaves the stations you model.
- Events at the same second are processed in this order: truck unloading, truck loading, returns, rentals.
- The truck starts at Grove St PATH at 06:00 and takes no new transfer after 22:00. It carries at most eight bikes. A transfer drives to a donor station, loads, drives to a destination and unloads. Bikes leave the donor when loading ends and arrive when unloading ends. Bikes that do not fit stay on the truck.
- Each stop takes 30 seconds plus 10 seconds per bike. The road time is the Manhattan distance between the stations at 20 km/h, and 1.5 times longer for a leg that starts from 07:30 to before 09:30 or from 16:30 to before 18:30 (`road_time` in `bike_inputs.py`).
- The operator has not said what a transfer costs.

## What to deliver

The [starter notebook](starter.ipynb), completed and running from top to bottom, with:

1. A demand model fitted on 2–15 September and checked on 16–29 September.
2. What the trip records say about the number of bikes at each station.
3. A simulator of the stations and the truck, checked against cases you worked out by hand.
4. Your truck rules compared with no truck on the same simulated days: the service level, how it depends on the amount of truck work, and how sure you are.
5. A recommendation for the operator, checked on 16–29 September, with what it depends on and what the operator should measure next.
6. If time allows, the same for all stations.

## Hand in before 16:55

Email the notebook, saved with its outputs, to the instructor **before 16:55**, one email per group. Late notebooks are not marked. Put the full names of every group member in the first cell and in the email, and name the file after your surnames, for example `bike_dupont_martin_nguyen.ipynb`. Send what you have at 16:50 even if it is unfinished.

## Individual check

From 16:55 to 17:00, each person answers five multiple-choice questions on paper, with devices put away.
