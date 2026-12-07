r"""The weather for the home page: the National Weather Service's current conditions and forecast for White Cloud, and
its active alerts for Brown and Doniphan counties (Kansas) and Richardson County (Nebraska), written into a built site
as weather.json. The home page reads that one file from its own site, so a visitor's browser asks no other site.

    python police\weather.py --out SITE          when the site is published (tools\deploy_website.py runs it after the
                                                 build; a scheduled refresh can run it again later)
    python police\weather.py --out SITE --answers FOLDER [--now 2026-12-07T00:30:00Z]
                                                 the same from answers saved in FOLDER, with no network (the tests)

It asks api.weather.gov, with the User-Agent the NWS asks every program to send ("ITPD website (iowatribepd.org)"):
  /points/LAT,LON                    White Cloud's forecast office and grid, and the address of its list of stations
  the forecast that answer names     the periods ahead (Tonight, Monday, ...): the next two are kept
  the stations that answer names     nearest first: the first within 60 km whose last reading is under 2 hours old
  /stations/ID/observations/latest   that reading: the current conditions
  /alerts/active?area=KS,NE          every active alert in the two states; kept: those naming one of the three counties
                                     by its SAME code (an alert names its counties that way whether it was issued for a
                                     county or for a forecast zone)
The settings (the place, its point, the counties) come from the weather.json the build wrote into the site from
content\weather.yml (or from that file itself, when SITE has none), so this needs only the built site and Python's own
library.

When the NWS cannot be reached, weather.json is left as it was (the page then shows no weather, or the last weather it
was given until that is too old) and this says why. A part that fails is left out and the rest is kept: no reading,
no forecast, or alerts not checked (`alerts: null`, which the page never shows as "no alerts").
Nothing is sent but the requests above, and nothing about who asks is kept.
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import math
import re
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

API = "https://api.weather.gov"
UA = "ITPD website (iowatribepd.org)"
ROOT = Path(__file__).resolve().parent
FRESH_READING = dt.timedelta(hours=2)        # a reading older than this is not "now"
NEAR_KM = 60.0                               # a station farther than this does not stand for White Cloud
SEVERE = ("Extreme", "Severe")               # the NWS's own severity words that make an alert a red one
WORDS_MOST = 1600                            # the most of an alert's description kept (whole paragraphs)
COMPASS = ["north", "north-northeast", "northeast", "east-northeast", "east", "east-southeast", "southeast",
           "south-southeast", "south", "south-southwest", "southwest", "west-southwest", "west", "west-northwest",
           "northwest", "north-northwest"]
# the NWS's picture codes (the last part of an icon's address) -> the site's own weather drawings (build.py's wx-* icons)
ICON = {"skc": "clear", "few": "clear", "sct": "partly", "bkn": "partly", "ovc": "cloud",
        "wind_skc": "wind", "wind_few": "wind", "wind_sct": "wind", "wind_bkn": "wind", "wind_ovc": "wind",
        "snow": "snow", "blizzard": "snow", "rain_snow": "snow",
        "rain_sleet": "ice", "snow_sleet": "ice", "fzra": "ice", "rain_fzra": "ice", "snow_fzra": "ice", "sleet": "ice",
        "rain": "rain", "rain_showers": "showers", "rain_showers_hi": "showers",
        "tsra": "storm", "tsra_sct": "storm", "tsra_hi": "storm",
        "tornado": "tornado", "hurricane": "hurricane", "tropical_storm": "hurricane",
        "dust": "fog", "smoke": "fog", "haze": "fog", "fog": "fog", "hot": "hot", "cold": "cold"}


class Ask:
    """Asks the NWS, or reads its saved answers (`answers`, a folder: one file to an address, for the tests)."""

    def __init__(self, answers: Path | None = None):
        self.answers = answers
        self.asked: list[str] = []

    @staticmethod
    def file_name(url: str) -> str:
        """The saved answer's file name for an address: /points/39.9743,-95.299 -> points_39.9743,-95.299.json"""
        tail = url[len(API):] if url.startswith(API) else url
        return re.sub(r"[^A-Za-z0-9.,-]+", "_", tail).strip("_") + ".json"

    def get(self, url: str) -> dict:
        if not url.startswith(API + "/"):
            raise ValueError(f"not an address of the NWS API: {url}")
        self.asked.append(url)
        if self.answers is not None:
            path = self.answers / self.file_name(url)
            if not path.exists():
                raise OSError(f"no saved answer for {url} ({path.name})")
            return json.loads(path.read_text(encoding="utf-8"))
        why = ""
        for attempt in range(3):                # the API sometimes answers 500 or 503 for a moment
            req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/geo+json"})
            try:
                with urllib.request.urlopen(req, timeout=25) as r:
                    return json.loads(r.read().decode("utf-8"))
            except urllib.error.HTTPError as e:
                why = f"answered {e.code}"
                if e.code < 500:
                    break
            except (urllib.error.URLError, TimeoutError, OSError, ValueError) as e:
                why = f"{type(e).__name__}: {e}"
            time.sleep(1.5 * (attempt + 1))
        raise OSError(f"{url} {why}")


# ---------------------------------------------------------------- reading the NWS's answers

def when(text: str | None) -> dt.datetime | None:
    if not text:
        return None
    try:
        t = dt.datetime.fromisoformat(text.replace("Z", "+00:00"))
    except ValueError:
        return None
    return t if t.tzinfo else t.replace(tzinfo=dt.timezone.utc)


def coord(v: float) -> str:
    """A latitude or longitude the way the NWS writes it: four places at most, no trailing zeros (-95.299, not
    -95.2990; the API answers the other form with a redirect)."""
    return f"{v:.4f}".rstrip("0").rstrip(".")


def stamp(t: dt.datetime) -> str:
    return t.astimezone(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def measure(q: dict | None, want: str) -> float | None:
    """A measurement in the unit wanted (degF, mph, percent), or None when it is missing or the NWS marks it as bad."""
    if not isinstance(q, dict) or q.get("value") is None or q.get("qualityControl") in ("X", "Q", "B"):
        return None
    v, unit = float(q["value"]), str(q.get("unitCode") or "")
    if want == "degF":
        return v if unit.endswith("degF") else v * 9 / 5 + 32
    if want == "mph":
        if unit.endswith("km_h-1"):
            return v / 1.609344
        if unit.endswith("m_s-1"):
            return v * 2.236936
        return v
    return v


def compass(deg: float | None) -> str | None:
    return None if deg is None else COMPASS[int((deg % 360) / 22.5 + 0.5) % 16]


def picture(icon_url: str | None) -> str | None:
    """The site's drawing for an NWS icon address (.../icons/land/night/sct,20/rain?size=medium): the first code, and
    whether it is a night one (clear and partly cloudy have their own night drawings)."""
    m = re.search(r"/icons/land/(day|night)/([a-z_]+)", icon_url or "")
    if not m:
        return None
    kind = ICON.get(m.group(2))
    if kind in ("clear", "partly"):
        return {"clear": "sun", "partly": "cloud-sun"}[kind] if m.group(1) == "day" else {"clear": "moon", "partly": "cloud-moon"}[kind]
    return kind


def km_between(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    a = math.sin((p2 - p1) / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(math.radians(lon2 - lon1) / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def paragraphs(text: str | None, most: int | None = None) -> list[str]:
    """An NWS text as plain paragraphs: its line breaks joined, its product code dropped, its "* WHAT..." headings
    written as words ("What: ..."), cut after whole paragraphs at `most` characters."""
    out, size = [], 0
    for block in re.split(r"\n\s*\n", (text or "").replace("\r\n", "\n")):
        p = re.sub(r"\s+", " ", block).strip()
        if not p or re.fullmatch(r"[A-Z0-9]{5,9}", p):        # the product's code, such as SVRTOP
            continue
        p = re.sub(r"^\* ([A-Z][A-Z ]+?)\.\.\.\s*", lambda m: m.group(1).strip().capitalize() + ": ", p)
        p = re.sub(r"^\*\s+", "", p)                         # any other bullet: its words alone
        if most is not None and out and size + len(p) > most:
            out.append("…")
            break
        out.append(p)
        size += len(p)
    return out


def reading(ask: Ask, stations_url: str, lat: float, lon: float, now: dt.datetime) -> dict | None:
    """The current conditions: the nearest station within NEAR_KM whose latest reading is fresh and has a temperature."""
    stations = ask.get(stations_url).get("features") or []
    for f in stations[:6]:
        p, geo = f.get("properties") or {}, (f.get("geometry") or {}).get("coordinates") or [None, None]
        if geo[0] is None:
            continue
        km = km_between(lat, lon, float(geo[1]), float(geo[0]))
        if km > NEAR_KM:
            break
        sid = p.get("stationIdentifier")
        if not sid or not re.fullmatch(r"[A-Z0-9]{3,6}", sid):
            continue
        try:
            obs = ask.get(f"{API}/stations/{sid}/observations/latest").get("properties") or {}
        except OSError:
            continue
        seen = when(obs.get("timestamp"))
        temp = measure(obs.get("temperature"), "degF")
        if seen is None or temp is None or now - seen > FRESH_READING or seen - now > dt.timedelta(minutes=10):
            continue
        feels = None
        for k in ("windChill", "heatIndex"):
            f2 = measure(obs.get(k), "degF")
            if f2 is not None and abs(f2 - temp) >= 3:
                feels = round(f2)
        speed, gust = measure(obs.get("windSpeed"), "mph"), measure(obs.get("windGust"), "mph")
        humid = measure(obs.get("relativeHumidity"), "percent")
        return {"station": sid, "where": str(p.get("name") or sid), "miles": round(km / 1.609344),
                "time": stamp(seen), "text": str(obs.get("textDescription") or "").strip() or None,
                "icon": picture(obs.get("icon")), "temp": round(temp), "feels": feels,
                "wind_from": compass(measure(obs.get("windDirection"), "deg")) if speed else None,
                "wind": None if speed is None else round(speed),
                "gust": round(gust) if gust is not None and speed is not None and gust > speed + 5 else None,
                "humidity": None if humid is None else round(humid)}
    return None


def forecast(ask: Ask, url: str, now: dt.datetime) -> list[dict]:
    """The next two periods that have not ended."""
    out = []
    for p in (ask.get(url).get("properties") or {}).get("periods") or []:
        start, end = when(p.get("startTime")), when(p.get("endTime"))
        if not start or not end or end <= now or p.get("temperature") is None:
            continue
        unit = p.get("temperatureUnit") or "F"
        temp = float(p["temperature"]) if unit == "F" else float(p["temperature"]) * 9 / 5 + 32
        rain = (p.get("probabilityOfPrecipitation") or {}).get("value")
        out.append({"name": str(p.get("name") or ""), "start": stamp(start), "end": stamp(end),
                    "day": bool(p.get("isDaytime")), "temp": round(temp),
                    "short": str(p.get("shortForecast") or "").strip(),
                    "detail": str(p.get("detailedForecast") or "").strip(),
                    "icon": picture(p.get("icon")), "rain": None if rain is None else int(rain)})
        if len(out) == 2:
            break
    return out


def alerts(ask: Ask, counties: list[dict], now: dt.datetime) -> list[dict]:
    """The active alerts that name one of the counties, the red (severe) ones first."""
    codes = {c["same"]: c for c in counties}
    states = sorted({c["state"] for c in counties})
    features = ask.get(f"{API}/alerts/active?area={','.join(states)}").get("features") or []
    # a message that a later one updates or replaces (the later one names it in its references) is left out
    replaced = {r.get(k) for f in features for r in ((f.get("properties") or {}).get("references") or [])
                for k in ("identifier", "@id") if r.get(k)}
    kept, seen = [], set()
    for f in features:
        p = f.get("properties") or {}
        if p.get("id") in replaced or p.get("@id") in replaced:
            continue
        same = set((p.get("geocode") or {}).get("SAME") or [])
        ours = [codes[c] for c in sorted(same & set(codes))]
        if not ours or p.get("status") != "Actual" or p.get("messageType") not in ("Alert", "Update"):
            continue
        ends = when(p.get("ends")) or when(p.get("expires"))
        if ends is not None and ends <= now:
            continue
        key = (p.get("event"), p.get("onset") or p.get("effective"), tuple(c["same"] for c in ours))
        if key in seen:                         # the same alert sent again (an update of one already kept)
            continue
        seen.add(key)
        awips = ((p.get("parameters") or {}).get("AWIPSidentifier") or [""])[0]
        kept.append({
            "event": str(p.get("event") or "Weather alert"),
            "level": "severe" if p.get("severity") in SEVERE else "advisory",
            "severity": p.get("severity"), "urgency": p.get("urgency"), "certainty": p.get("certainty"),
            "counties": [f"{c['name']}, {c['state']}" for c in ours],
            "office": awips[-3:] if re.fullmatch(r"[A-Z0-9]{4,9}", awips or "") else None,
            "sender": str(p.get("senderName") or "the National Weather Service"),
            "sent": stamp(when(p.get("sent"))) if when(p.get("sent")) else None,
            "onset": stamp(when(p.get("onset") or p.get("effective"))) if when(p.get("onset") or p.get("effective")) else None,
            "ends": stamp(ends) if ends else None,
            "headline": str(p.get("headline") or "").strip() or None,
            "words": paragraphs(p.get("description"), WORDS_MOST),
            "todo": paragraphs(p.get("instruction"), WORDS_MOST // 2),
        })
    kept.sort(key=lambda a: (a["level"] != "severe", a["onset"] or ""))
    return kept


# ---------------------------------------------------------------- the settings, and the file

def settings(site: Path) -> dict:
    """The place, its point and the counties: from the site's weather.json (written by the build), else content\\weather.yml."""
    made = site / "weather.json"
    if made.exists():
        try:
            ask = json.loads(made.read_text(encoding="utf-8")).get("ask")
            if ask:
                return ask
        except ValueError:
            pass
    import yaml                                   # only when the site has no weather.json of the build's own
    w = yaml.safe_load((ROOT / "content" / "weather.yml").read_text(encoding="utf-8"))
    return ask_from(w)


def ask_from(w: dict) -> dict:
    """What weather.py needs of content\\weather.yml (the build writes this into the site's weather.json)."""
    return {"place": w["place"], "lat": w["point"]["lat"], "lon": w["point"]["lon"], "page": w["forecast_page"],
            "counties": [{"name": c["name"], "state": c["state"], "same": c["same"], "office": c["office"]["id"]}
                         for c in w["counties"]]}


def empty(ask: dict) -> dict:
    """The weather.json the build writes: the settings and no weather (the page shows none)."""
    return {"v": 1, "made": None, "place": ask["place"], "office": None, "now": None, "periods": [], "alerts": None,
            "ask": ask}


def fetch(ask_cfg: dict, ask: Ask, now: dt.datetime) -> tuple[dict, list[str]]:
    """-> (the new weather.json, what could not be had)"""
    lat, lon = float(ask_cfg["lat"]), float(ask_cfg["lon"])
    point = ask.get(f"{API}/points/{coord(lat)},{coord(lon)}").get("properties") or {}
    problems = []
    data = empty(ask_cfg)
    data["office"] = point.get("gridId")
    data["made"] = stamp(now)
    try:
        data["now"] = reading(ask, point["observationStations"], lat, lon, now)
        if data["now"] is None:
            problems.append("no station near enough had a fresh reading")
    except (OSError, KeyError, ValueError) as e:
        problems.append(f"the current conditions: {e}")
    try:
        data["periods"] = forecast(ask, point["forecast"], now)
    except (OSError, KeyError, ValueError) as e:
        problems.append(f"the forecast: {e}")
    try:
        data["alerts"] = alerts(ask, ask_cfg["counties"], now)
    except (OSError, KeyError, ValueError) as e:
        problems.append(f"the alerts: {e}")
    return data, problems


def write(site: Path, data: dict) -> Path:
    target = site / "weather.json"
    part = site / "weather.json.part"
    part.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8", newline="\n")
    part.replace(target)
    return target


def main(argv: list[str]) -> int:
    ap = argparse.ArgumentParser(description="Write the NWS weather for the home page into a built site (weather.json).")
    ap.add_argument("--out", required=True, help="the built site's folder")
    ap.add_argument("--answers", help="a folder of saved NWS answers to read instead of asking (the tests)")
    ap.add_argument("--now", help="the time to judge freshness by (the tests), e.g. 2026-12-07T00:30:00Z")
    a = ap.parse_args(argv)
    site = Path(a.out)
    if not site.is_dir():
        print(f"No site at {site}: build it first.")
        return 2
    now = when(a.now) if a.now else dt.datetime.now(dt.timezone.utc)
    cfg = settings(site)
    try:
        data, problems = fetch(cfg, Ask(Path(a.answers) if a.answers else None), now)
    except (OSError, KeyError, ValueError) as e:
        print(f"The National Weather Service could not be reached ({e}). weather.json was left as it was.")
        return 1
    if data["now"] is None and not data["periods"] and data["alerts"] is None:
        print("Nothing came back from the National Weather Service. weather.json was left as it was.")
        return 1
    target = write(site, data)
    shown = []
    if data["now"]:
        n = data["now"]
        shown.append(f"{n['temp']}°F {n['text'] or ''} at {n['where']} ({n['miles']} mi)")
    shown += [f"{p['name']}: {p['short']}, {'high' if p['day'] else 'low'} {p['temp']}°F" for p in data["periods"]]
    shown.append("alerts not checked" if data["alerts"] is None else
                 f"{len(data['alerts'])} alert(s)" + "".join(f"; {x['event']} ({', '.join(x['counties'])})" for x in data["alerts"]))
    print(f"Wrote {target}: " + " | ".join(shown) + ("" if not problems else "\nLeft out: " + "; ".join(problems)))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
