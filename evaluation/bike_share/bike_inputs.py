"""Data and fixed assumptions for the bike-share evaluation.

Trips come from the official Citi Bike Jersey City archive for September 2024.
Dock counts come from a later Citi Bike station snapshot. Station positions are
the median coordinates recorded for each station in the archive.
"""

import csv
from dataclasses import dataclass
from datetime import date, datetime
import heapq
from io import TextIOWrapper
from itertools import count
import math
from pathlib import Path
from zipfile import ZipFile


ARCHIVE = "JC-202409-citibike-tripdata.csv.zip"
FIT_DATES = [date(2024, 9, d) for d in range(2, 16)]      # Monday 2 to Sunday 15 September
CHECK_DATES = [date(2024, 9, d) for d in range(16, 30)]   # Monday 16 to Sunday 29 September

# station id: (name, docks or None when the snapshot has no entry, latitude, longitude)
STATIONS = {
    '4028.03': ('3 St & 3 Ave', 79, 40.67507, -73.98775),
    '4590.01': ('Soissons Landing', None, 40.69232, -74.01487),
    '4596.09': ('Lawrence St & Willoughby St', 63, 40.69236, -73.98632),
    '4677.01': ('Cadman Plaza E & Tillary St', 52, 40.69598, -73.99015),
    '4798.10': ('Stephen St & Seneca Ave', 15, 40.69880, -73.90070),
    '4812.04': ('Sands St Gate', 19, 40.69957, -73.97983),
    '4846.01': ('South St & Whitehall St', 51, 40.70122, -74.01234),
    '4953.04': ('South St & Gouverneur Ln', 43, 40.70355, -74.00670),
    '4962.01': ('Broadway & Battery Pl', 52, 40.70463, -74.01362),
    '4993.02': ('Pearl St & Hanover Square', 68, 40.70472, -74.00926),
    '4993.13': ('Old Slip & South St', 93, 40.70337, -74.00787),
    '4993.15': ('Water St & Gouverneur Ln', 37, 40.70470, -74.00803),
    '5024.10': ('Water St & Fletcher St', 79, 40.70641, -74.00560),
    '5033.01': ('Broadway & Morris St', 69, 40.70595, -74.01322),
    '5065.10': ('Maiden Ln & Pearl St', 29, 40.70706, -74.00732),
    '5065.12': ('William St & Pine St', 57, 40.70718, -74.00887),
    '5065.14': ('Cliff St & Fulton St', 65, 40.70838, -74.00495),
    '5073.07': ('Greenwich St & Rector St', None, 40.70807, -74.01356),
    '5099.02': ('Waterbury St & Stagg St', 23, 40.71019, -73.93734),
    '5105.09': ('Liberty St & Nassau St', 45, 40.70859, -74.00935),
    '5114.06': ('West Thames St', 73, 40.70835, -74.01713),
    '5114.08': ('South End Ave & Albany St', 45, 40.70996, -74.01654),
    '5137.11': ('Fulton St & William St', 43, 40.70960, -74.00655),
    '5207.01': ('Centre St & Chambers St', 57, 40.71273, -74.00461),
    '5216.06': ('Vesey St & Church St', 78, 40.71222, -74.01047),
    '5288.09': ('Warren St & W Broadway', 71, 40.71474, -74.00911),
    '5297.02': ('Vesey Pl & River Terrace', 57, 40.71534, -74.01658),
    '5300.05': ('Metropolitan Ave & Meeker Ave', 30, 40.71413, -73.95234),
    '5303.08': ('Canal St & Rutgers St', 45, 40.71427, -73.98990),
    '5329.03': ('West St & Chambers St', None, 40.71755, -74.01322),
    '5329.08': ('Murray St & West St', None, 40.71503, -74.01246),
    '5343.11': ('Orchard St & Grand St', 45, 40.71732, -73.99068),
    '5351.03': ('Bayard St & Baxter St', 43, 40.71602, -73.99974),
    '5351.07': ('Walker St & Baxter St', 47, 40.71741, -73.99957),
    '5359.11': ('Leonard St & Church St', 46, 40.71757, -74.00555),
    '5359.12': ('Duane St & Hudson St', 44, 40.71703, -74.00925),
    '5359.13': ('Church St & Worth St', 45, 40.71689, -74.00650),
    '5368.03': ('River Ter & Warren St', 69, 40.71760, -74.01588),
    '5382.07': ('Forsyth St & Grand St', 93, 40.71780, -73.99316),
    '5391.06': ('Lispenard St & Broadway', 79, 40.71939, -74.00247),
    '5400.05': ('Harrison St & Hudson St', 39, 40.71871, -74.00900),
    '5422.04': ('Howard St & Lafayette St', 39, 40.71911, -73.99973),
    '5422.09': ('Lafayette St & Grand St', 78, 40.72028, -73.99879),
    '5470.02': ('N Moore St & Hudson St', None, 40.71996, -74.00844),
    '5470.10': ('Greenwich St & Hubert St', 51, 40.72132, -74.01006),
    '5470.12': ('North Moore St & Greenwich St', 44, 40.72020, -74.01030),
    '5492.05': ('Cleveland Pl & Spring St', 33, 40.72210, -73.99725),
    '5520.09': ('N 15 St & Wythe Ave', 54, 40.72405, -73.95574),
    '5523.02': ('Stanton St & Chrystie St', 47, 40.72229, -73.99148),
    '5539.06': ('Laight St & Hudson St', 87, 40.72185, -74.00772),
    '5558.04': ('Wythe Ave & N 13 St', 43, 40.72277, -73.95702),
    '5561.06': ('Lafayette St & Jersey St', None, 40.72456, -73.99565),
    '5578.02': ('Watts St & Greenwich St', 54, 40.72406, -74.00966),
    '5593.01': ('E 1 St & 1 Ave', 75, 40.72336, -73.98865),
    '5602.06': ('Greene St & Prince St', 45, 40.72512, -73.99930),
    '5616.01': ('E 9 St & Ave C', 50, 40.72521, -73.97769),
    '5626.15': ('1 Ave & E 6 St', 94, 40.72633, -73.98617),
    '5644.05': ('W Broadway & W Houston St', 50, 40.72638, -74.00047),
    '5653.12': ('Spring St & Hudson St', 63, 40.72584, -74.00765),
    '5679.08': ('Bleecker St & Crosby St', 63, 40.72616, -73.99510),
    '5687.04': ('MacDougal St & Prince St', 56, 40.72710, -74.00297),
    '5696.03': ('Pier 40 - Hudson River Park', 23, 40.72771, -74.01130),
    '5712.12': ('E 5 St & Cooper Sq', 50, 40.72769, -73.99099),
    '5730.08': ('Greenwich St & W Houston St', 80, 40.72885, -74.00859),
    '5763.03': ('Carmine St & 6 Ave', 63, 40.73039, -74.00215),
    '5805.07': ('7 Ave S & Bleecker St', 87, 40.73214, -74.00364),
    '5847.08': ('Washington St & Barrow St', 57, 40.73191, -74.00877),
    '5905.12': ('Broadway & E 14 St', 114, 40.73455, -73.99074),
    '5971.08': ('E 20 St & 2 Ave', 84, 40.73588, -73.98205),
    '5971.09': ('E 22 St & 2 Ave', 49, 40.73717, -73.98123),
    '6072.06': ('Greenwich Ave & 8 Ave', 75, 40.73902, -74.00264),
    '6072.11': ('8 Ave & W 16 St', 36, 40.74098, -74.00170),
    '6115.06': ('Hudson St & W 13 St', None, 40.74006, -74.00527),
    '6115.09': ('W 15 St & 10 Ave', 57, 40.74275, -74.00747),
    '6148.02': ('W 17 St & 8 Ave', 74, 40.74178, -74.00150),
    '6157.04': ('10 Ave & W 14 St', 81, 40.74198, -74.00832),
    '6190.08': ('9 Ave & W 18 St', 84, 40.74317, -74.00366),
    '6203.02': ('Jackson Ave & 46 Rd', 27, 40.74525, -73.94733),
    '6215.04': ('W 25 St & 6 Ave', 51, 40.74395, -73.99145),
    '6230.02': ('1 Ave & E 38 St', 39, 40.74620, -73.97182),
    '6233.04': ('Pier 61 at Chelsea Piers', 43, 40.74687, -74.00821),
    '6257.03': ('W 24 St & 7 Ave', 79, 40.74488, -73.99530),
    '6373.07': ('W 30 St & 8 Ave', 66, 40.74965, -73.99521),
    '6398.06': ('W 37 St & 5 Ave', 60, 40.75038, -73.98339),
    '6432.11': ('E 40 St & Park Ave', 123, 40.75076, -73.97833),
    '6441.06': ('W 37 St & Broadway', 84, 40.75227, -73.98771),
    '6450.05': ('8 Ave & W 31 St', 97, 40.75059, -73.99468),
    '6459.04': ('10 Ave & W 28 St', 69, 40.75066, -74.00177),
    '6459.07': ('W 30 St & 10 Ave', 56, 40.75269, -74.00235),
    '6474.11': ('E 40 St & 5 Ave', 93, 40.75206, -73.98163),
    '6517.08': ('W 42 St & 6 Ave', 54, 40.75492, -73.98455),
    '6535.04': ('W 34 St & Hudson Blvd E', 57, 40.75517, -74.00060),
    '6551.02': ('W 44 St & 5 Ave', 68, 40.75500, -73.98014),
    '6551.11': ('E 43 St & Madison Ave', 56, 40.75355, -73.97897),
    '6584.12': ('E 47 St & Park Ave', 81, 40.75510, -73.97499),
    '6593.14': ('W 43 St & 6 Ave', 63, 40.75527, -73.98317),
    '6593.15': ('6 Ave & W 45 St', 67, 40.75695, -73.98263),
    '6611.02': ('W 37 St & 10 Ave', 39, 40.75660, -73.99790),
    '6611.07': ('Hudson Blvd W & W 36 St', 47, 40.75676, -73.99971),
    '6659.10': ('E 50 St & Park Ave', 37, 40.75733, -73.97423),
    '6708.04': ('Broadway & W 48 St', 103, 40.76018, -73.98487),
    '6726.01': ('11 Ave & W 41 St', 55, 40.76030, -73.99884),
    '6740.01': ('W 52 St & 6 Ave', 59, 40.76133, -73.97982),
    '6756.05': ('W 44 St & 11 Ave', 79, 40.76201, -73.99698),
    '6762.02': ('E 58 St & 3 Ave', 49, 40.76096, -73.96724),
    '6765.01': ('12 Ave & W 40 St', 76, 40.76088, -74.00278),
    '6809.09': ('W 55 St & 6 Ave', 77, 40.76319, -73.97843),
    '6839.04': ('E 58 St & Madison Ave', 66, 40.76303, -73.97210),
    '6884.03': ('W 56 St & 8 Ave', 50, 40.76596, -73.98314),
    '6896.16': ('E 68 St & 3 Ave', 36, 40.76713, -73.96225),
    '7028.04': ('3 Ave & E 72 St', 35, 40.76994, -73.96061),
    '7059.08': ('West End Ave & W 60 St', 39, 40.77237, -73.99005),
    '7092.06': ('E 77 St & 3 Ave', 46, 40.77314, -73.95856),
    '7116.04': ('W 67 St & Broadway', 31, 40.77493, -73.98267),
    '7288.04': ('Riverside Dr & W 72 St', 41, 40.78058, -73.98562),
    '7311.07': ('W 78 St & Broadway', 39, 40.78340, -73.98093),
    '7646.04': ('W 110 St & Amsterdam Ave', 45, 40.80269, -73.96295),
    '8358.03': ('W 180 St & Ft Washington Ave', 24, 40.84997, -73.93842),
    'HB101': ('Hoboken Terminal - Hudson St & Hudson Pl', 24, 40.73594, -74.03030),
    'HB102': ('Hoboken Terminal - River St & Hudson Pl', None, 40.73607, -74.02913),
    'HB103': ('South Waterfront Walkway - Sinatra Dr & 1 St', 30, 40.73698, -74.02778),
    'HB105': ('City Hall - Washington St & 1 St', 8, 40.73736, -74.03097),
    'HB201': ('12 St & Sinatra Dr N', 28, 40.75060, -74.02402),
    'HB202': ('14 St Ferry - 14 St & Shipyard Ln', 32, 40.75296, -74.02435),
    'HB203': ('Bloomfield St & 15 St', 14, 40.75453, -74.02658),
    'HB301': ('4 St & Grand St', 18, 40.74226, -74.03511),
    'HB302': ('6 St & Grand St', 18, 40.74440, -74.03450),
    'HB303': ('Clinton St & 7 St', 18, 40.74542, -74.03332),
    'HB304': ('7 St & Monroe St', 22, 40.74641, -74.03798),
    'HB305': ('9 St HBLR - Jackson St & 8 St', 18, 40.74791, -74.03841),
    'HB401': ('Southwest Park - Jackson St & Observer Hwy', 20, 40.73755, -74.04166),
    'HB402': ('Madison St & 1 St', 21, 40.73879, -74.03930),
    'HB404': ('Mama Johnson Field - 4 St & Jackson St', 22, 40.74314, -74.04004),
    'HB407': ('Adams St & 2 St', 15, 40.73981, -74.03690),
    'HB408': ('Marshall St & 2 St', 18, 40.74080, -74.04252),
    'HB409': ('Clinton St & Newark St', 14, 40.73743, -74.03571),
    'HB501': ('Columbus Park - Clinton St & 9 St', 26, 40.74816, -74.03245),
    'HB502': ('11 St & Washington St', 24, 40.74998, -74.02715),
    'HB503': ('Madison St & 10 St', 21, 40.74994, -74.03586),
    'HB505': ('Willow Ave & 12 St', 15, 40.75187, -74.03038),
    'HB506': ('Grand St & 14 St', 19, 40.75409, -74.03160),
    'HB601': ('Church Sq Park - 5 St & Park Ave', 21, 40.74266, -74.03223),
    'HB602': ('Stevens - River Ter & 6 St', 18, 40.74313, -74.02699),
    'HB603': ('8 St & Washington St', 21, 40.74598, -74.02820),
    'HB608': ('2 St & Park Ave', 15, 40.73915, -74.03308),
    'HB609': ('River St & 1 St', 24, 40.73722, -74.02887),
    'HB610': ('Adams St & 12 St', 15, 40.75189, -74.03329),
    'HB611': ('4 St & River St', 14, 40.74081, -74.02741),
    'JC002': ('Paulus Hook', 14, 40.71415, -74.03355),
    'JC003': ('City Hall', 22, 40.71773, -74.04385),
    'JC006': ('Warren St', 22, 40.72112, -74.03805),
    'JC008': ('Newport Pkwy', 14, 40.72874, -74.03211),
    'JC009': ('Hamilton Park', 26, 40.72760, -74.04425),
    'JC013': ('Marin Light Rail', 26, 40.71458, -74.04282),
    'JC014': ('Columbus Drive', 14, 40.71836, -74.03891),
    'JC018': ('5 Corners Library', 18, 40.73496, -74.05950),
    'JC019': ('Hilltop', 26, 40.73117, -74.05757),
    'JC020': ('Baldwin at Montgomery', 14, 40.72366, -74.06419),
    'JC022': ('Oakland Ave', 26, 40.73760, -74.05248),
    'JC023': ('Brunswick St', 22, 40.72418, -74.05066),
    'JC024': ('Pershing Field', 18, 40.74268, -74.05179),
    'JC027': ('Jersey & 6th St', 14, 40.72529, -74.04557),
    'JC032': ('Newark Ave', 22, 40.72153, -74.04630),
    'JC034': ('Christ Hospital', 22, 40.73479, -74.05044),
    'JC035': ('Van Vorst Park', 22, 40.71849, -74.04773),
    'JC038': ('Essex Light Rail', 22, 40.71277, -74.03649),
    'JC051': ('Union St', 18, 40.71821, -74.08364),
    'JC052': ('Liberty Light Rail', 22, 40.71124, -74.05570),
    'JC053': ('Lincoln Park', 18, 40.72461, -74.07841),
    'JC055': ('McGinley Square', 21, 40.72534, -74.06762),
    'JC057': ('Riverview Park', 18, 40.74432, -74.04399),
    'JC059': ('Heights Elevator', 18, 40.74872, -74.04044),
    'JC063': ('Jackson Square', 18, 40.71113, -74.07890),
    'JC065': ('Dey St', 18, 40.73771, -74.06692),
    'JC066': ('Newport PATH', 18, 40.72722, -74.03376),
    'JC072': ('Morris Canal', 14, 40.71242, -74.03853),
    'JC074': ('Jersey & 3rd', 14, 40.72333, -74.04595),
    'JC075': ('Monmouth and 6th', 14, 40.72569, -74.04879),
    'JC076': ('Dixon Mills', 18, 40.72163, -74.04997),
    'JC077': ('Astor Place', 14, 40.71928, -74.07126),
    'JC078': ('Lafayette Park', 14, 40.71346, -74.06286),
    'JC080': ('Leonard Gordon Park', 14, 40.74591, -74.05727),
    'JC081': ('Brunswick & 6th', 14, 40.72601, -74.05039),
    'JC082': ('Manila & 1st', 18, 40.72165, -74.04288),
    'JC084': ('Communipaw & Berry Lane', 14, 40.71436, -74.06661),
    'JC093': ('Fairmount Ave', 18, 40.72573, -74.07196),
    'JC094': ('Glenwood Ave', 18, 40.72755, -74.07106),
    'JC095': ('Bergen Ave', 14, 40.72210, -74.07146),
    'JC097': ('York St & Marin Blvd', 18, 40.71662, -74.04241),
    'JC098': ('Washington St', 18, 40.72429, -74.03548),
    'JC099': ('Montgomery St', 14, 40.71942, -74.05099),
    'JC102': ('Grand St', 18, 40.71518, -74.03768),
    'JC103': ('Journal Square', 18, 40.73367, -74.06250),
    'JC104': ('Harborside', None, 40.71925, -74.03423),
    'JC105': ('Hoboken Ave at Monmouth St', 32, 40.73521, -74.04696),
    'JC107': ('Grant Ave & MLK Dr', 18, 40.70920, -74.08084),
    'JC108': ('Bergen Ave & Stegman St', 19, 40.70658, -74.08670),
    'JC109': ('Bergen Ave & Sip Ave', 33, 40.73101, -74.06444),
    'JC110': ('JC Medical Center', 21, 40.71539, -74.04969),
    'JC115': ('Grove St PATH', 42, 40.71941, -74.04309),
    'JC116': ('Exchange Pl', 30, 40.71637, -74.03434),
}

GROVE = "JC115"
# Grove St PATH and the 13 stations within 700 m of it in a straight line.
CLUSTER = ("JC115", "JC003", "JC082", "JC097", "JC032", "JC014", "JC035",
           "JC006", "JC074", "JC013", "JC076", "JC102", "JC099", "JC027")

# The truck
TRUCK_CAPACITY = 8              # bikes
TRUCK_START = 6 * 3600          # starts at Grove St PATH at 06:00 ...
TRUCK_END = 22 * 3600           # ... and takes no new transfer after 22:00
SPEED = 20 / 3.6                # metres per second on the Manhattan distance
RUSH = ((7.5 * 3600, 9.5 * 3600), (16.5 * 3600, 18.5 * 3600))
RUSH_FACTOR = 1.5


@dataclass(frozen=True)
class Trip:
    start_station: str
    end_station: str
    started: datetime
    ended: datetime


def find_archive():
    for folder in (Path.cwd(), *Path.cwd().parents):
        for location in (folder, folder / "data" / "raw" / "citibike"):
            if (location / ARCHIVE).is_file():
                return location / ARCHIVE
    raise FileNotFoundError(f"Place {ARCHIVE} beside the notebook or in data/raw/citibike/.")


def load_trips(path=None):
    """All September trips with a start and an end station, in start order."""
    trips = []
    with ZipFile(path or find_archive()) as archive, archive.open(ARCHIVE.removesuffix(".zip")) as binary:
        for row in csv.DictReader(TextIOWrapper(binary, encoding="utf-8-sig", newline="")):
            if row["start_station_id"] and row["end_station_id"]:
                trips.append(Trip(row["start_station_id"], row["end_station_id"],
                                  datetime.fromisoformat(row["started_at"]),
                                  datetime.fromisoformat(row["ended_at"])))
    return sorted(trips, key=lambda trip: trip.started)


def distance(a, b):
    """Manhattan distance in metres between two stations."""
    _, _, lat_a, lon_a = STATIONS[a]
    _, _, lat_b, lon_b = STATIONS[b]
    north = (lat_b - lat_a) * 111_320
    east = (lon_b - lon_a) * 111_320 * math.cos(math.radians((lat_a + lat_b) / 2))
    return abs(north) + abs(east)


def road_time(a, b, depart):
    """Driving seconds from station a to b for a leg that starts depart seconds after midnight."""
    seconds = distance(a, b) / SPEED
    if any(start <= depart % 86_400 < end for start, end in RUSH):
        seconds *= RUSH_FACTOR
    return seconds


def handling_time(bikes):
    """Seconds the truck spends at one stop."""
    return 30 + 10 * bikes


# At the same second: unloading, loading, returns, rentals, then anything else.
EVENT_ORDER = {"unload": 0, "load": 1, "return": 2, "rental": 3}


class EventQueue:
    """Events come out in time order, ties in EVENT_ORDER, then in the order added."""

    def __init__(self):
        self._heap, self._sequence = [], count()

    def add(self, seconds, kind, station=None, data=None):
        heapq.heappush(self._heap, (seconds, EVENT_ORDER.get(kind, 9), next(self._sequence), kind, station, data))

    def __bool__(self):
        return bool(self._heap)

    def next(self):
        """Return (seconds, kind, station, data) of the next event."""
        seconds, _, _, kind, station, data = heapq.heappop(self._heap)
        return seconds, kind, station, data
