/* The home page's weather: the National Weather Service's current conditions and forecast for White Cloud, and its
   alerts for Brown and Doniphan counties (Kansas) and Richardson County (Nebraska). police\weather.py writes them into
   this site's weather.json when the site is published; this reads that one file from this same site and asks nothing
   of any other site.
   The card is the plain one the officer prefers (2026-12-07: the illustrated sky of 2026-12-06 "looks cartoony"): the
   site's own small weather drawings, the temperature, the next two periods, whether an alert is in effect.
   What is too old to be right is left off: a reading more than two hours old, a forecast period that has ended, an
   alert that has ended, and all of it once the file is a day old. "No weather alerts" is said only while the file is
   under three hours old. With nothing left to show, nothing is shown: the card and the alerts stay hidden. */
(function () {
  "use strict";

  var card = document.querySelector("[data-weather]");
  var bar = document.querySelector("[data-weather-alerts]");
  if (!card || !window.fetch || !window.Intl || location.protocol === "file:") { return; }

  var HOUR = 3600000;
  var zone = document.body.getAttribute("data-zone") || "America/Chicago";
  var NS = (document.querySelector("svg") || {}).namespaceURI;
  /* the site's own weather drawings (build.py's list): the names weather.py gives, and the marks the alerts use */
  var DRAW = {
    "sun": "#i-wx-sun", "moon": "#i-wx-moon", "cloud-sun": "#i-wx-cloud-sun", "cloud-moon": "#i-wx-cloud-moon",
    "cloud": "#i-wx-cloud", "rain": "#i-wx-rain", "showers": "#i-wx-showers", "storm": "#i-wx-storm",
    "snow": "#i-wx-snow", "ice": "#i-wx-ice", "wind": "#i-wx-wind", "fog": "#i-wx-fog", "tornado": "#i-wx-tornado",
    "hurricane": "#i-wx-hurricane", "hot": "#i-wx-hot", "cold": "#i-wx-cold",
    "warning": "#i-warning", "check": "#i-check", "chevron": "#i-chevron"
  };
  var WEATHER = ["sun", "moon", "cloud-sun", "cloud-moon", "cloud", "rain", "showers", "storm", "snow", "ice", "wind",
    "fog", "tornado", "hurricane", "hot", "cold"];

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) { e.className = cls; }
    if (text !== undefined && text !== null) { e.textContent = String(text); }
    return e;
  }
  function add(parent) {
    for (var i = 1; i < arguments.length; i++) {
      var c = arguments[i];
      if (c === null || c === undefined || c === "") { continue; }
      parent.appendChild(typeof c === "string" ? document.createTextNode(c) : c);
    }
    return parent;
  }
  function drawing(name, cls) {
    if (!NS || !DRAW[name]) { return null; }
    var svg = document.createElementNS(NS, "svg"), use = document.createElementNS(NS, "use");
    svg.setAttribute("class", "i" + (cls ? " " + cls : ""));
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("focusable", "false");
    use.setAttribute("href", DRAW[name]);
    svg.appendChild(use);
    return svg;
  }
  /* a drawing in its round ground, or nothing when there is no drawing for the weather */
  function art(name, ground, cls) {
    var d = drawing(name, cls);
    return d ? add(el("span", ground), d) : null;
  }

  /* with no picture code from the NWS, its words: "Light Rain and Fog/Mist" is rain */
  var WORDS = [[/tornado|funnel/, "tornado"], [/hurricane|tropical/, "hurricane"], [/thunder|t-?storm/, "storm"],
    [/sleet|freezing|ice/, "ice"], [/snow|flurr|blizzard/, "snow"], [/shower/, "showers"], [/rain|drizzle/, "rain"],
    [/fog|mist|haze|smoke|dust/, "fog"], [/wind|breez|gust/, "wind"], [/mostly (sunny|clear)|few clouds/, "sun"],
    [/partly|mostly cloudy|scattered|broken/, "cloud-sun"], [/cloud|overcast/, "cloud"], [/sun|clear|fair/, "sun"],
    [/hot/, "hot"], [/cold/, "cold"]];
  /* the sun by day and the moon by night, whatever the hour the reading was taken */
  var FLIP = { "sun": "moon", "moon": "sun", "cloud-sun": "cloud-moon", "cloud-moon": "cloud-sun" };
  function picture(icon, words, when) {
    var name = WEATHER.indexOf(icon) >= 0 ? icon : null;
    var text = String(words || "").toLowerCase();
    for (var i = 0; !name && i < WORDS.length; i++) { if (WORDS[i][0].test(text)) { name = WORDS[i][1]; } }
    var moonlit = /moon/.test(name || "");
    return FLIP[name] && ((when === "night" && !moonlit) || (when === "day" && moonlit)) ? FLIP[name] : name;
  }
  /* how high the sun stands at a place at time t, in degrees (the almanac's short reckoning: near enough to tell day
     from night) */
  function sunHeight(t, lat, lon) {
    var r = Math.PI / 180, d = t / 864e5 - 10957.5, g = (357.529 + 0.98560028 * d) * r;
    var l = (280.459 + 0.98564736 * d + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * r, e = 23.439 * r;
    var dec = Math.asin(Math.sin(e) * Math.sin(l)), ra = Math.atan2(Math.cos(e) * Math.sin(l), Math.cos(l));
    var ha = (280.46061837 + 360.98564736629 * d + lon) * r - ra;
    return Math.asin(Math.sin(lat * r) * Math.sin(dec) + Math.cos(lat * r) * Math.cos(dec) * Math.cos(ha)) / r;
  }
  /* day while the sun is up, night once it is down; between, the NWS's own picture is kept */
  function hourOf(t, ask) {
    var h = sunHeight(t, +(ask && ask.lat) || 39.9743, +(ask && ask.lon) || -95.299);
    return h > 0 ? "day" : h > -6 ? "dusk" : "night";
  }

  function time(text) {
    var t = text ? Date.parse(text) : NaN;
    return isNaN(t) ? null : t;
  }
  function fmt(t, opts) {
    opts.timeZone = zone;
    try { return new Intl.DateTimeFormat("en-US", opts).format(new Date(t)); } catch (e) {
      delete opts.timeZone;
      return new Intl.DateTimeFormat("en-US", opts).format(new Date(t));
    }
  }
  /* the time on the department's own clock, with its zone (7:30 PM CST), so a visitor in another zone reads it right */
  function clock(t) { return fmt(t, { hour: "numeric", minute: "2-digit", timeZoneName: "short" }); }
  function dayOf(t) { return fmt(t, { year: "numeric", month: "2-digit", day: "2-digit" }); }
  /* a time said the way the NWS says it: "7:30 PM CST" today, "7:30 PM CST Tuesday" this week, then with the date */
  function at(t, now) {
    if (dayOf(t) === dayOf(now)) { return clock(t); }
    if (Math.abs(t - now) < 6 * 24 * HOUR) { return clock(t) + " " + fmt(t, { weekday: "long" }); }
    return clock(t) + " " + fmt(t, { month: "long", day: "numeric" });
  }
  function list(names) {
    if (names.length < 2) { return names.join(""); }
    return names.slice(0, -1).join(", ") + (names.length > 2 ? "," : "") + " or " + names[names.length - 1];
  }

  /* ---- the alerts: a band across the top of the page, each one opening to the NWS's own words ---- */
  function drawAlerts(alerts, made, now) {
    var holder = bar.querySelector("[data-wx-alert-list]");
    if (!holder) { return; }
    alerts.forEach(function (a) {
      var severe = a.level === "severe";
      var item = el("li", "wx-alert " + (severe ? "is-severe" : "is-advisory"));
      var box = el("details", "wx-alert-box");
      var sum = el("summary", "wx-alert-sum");
      var what = el("span", "wx-alert-what");
      var onset = time(a.onset), ends = time(a.ends);
      var span = "";
      if (onset && onset > now) {
        /* the end said without its day when it is the same day as the start: "from 9:00 AM Monday until 6:00 PM" */
        span = "from " + at(onset, now) + (ends ? " until " + (dayOf(ends) === dayOf(onset) ? clock(ends) : at(ends, now)) : "");
      } else if (ends) { span = "until " + at(ends, now); }
      /* a county's state kept with its name on a narrow screen ("Richardson County, NE", never "NE" alone on a line) */
      var where = (a.counties || []).map(function (c) { return c.replace(/, ([A-Z]{2})$/, ",\u00A0$1"); });
      add(what, el("strong", "wx-alert-event", a.event),
          where.length ? el("span", "wx-alert-where", "for " + where.join(" and ")) : null,
          span ? el("span", "wx-alert-when", span) : null);
      add(sum, drawing("warning", "wx-alert-i"), what, add(el("span", "wx-alert-open"), el("span", "wx-alert-open-words", "Details"), drawing("chevron", "wx-alert-chev")));
      var body = el("div", "wx-alert-body");
      (a.words || []).forEach(function (p) { add(body, el("p", null, p)); });
      if (a.todo && a.todo.length) {
        var todo = el("div", "wx-alert-todo");
        add(todo, el("p", "wx-alert-todo-head", "What to do"));
        a.todo.forEach(function (p) { add(todo, el("p", null, p)); });
        add(body, todo);
      }
      var sent = time(a.sent);
      add(body, el("p", "wx-alert-from", "Issued by " + a.sender + (sent ? " at " + at(sent, now) : "") + "."));
      add(box, sum, body);
      add(item, box);
      holder.appendChild(item);
    });
    var asof = bar.querySelector("[data-wx-asof]");
    if (asof) { asof.textContent = " as of " + at(made, now); }
    var foot = bar.querySelector("[data-wx-alerts-foot]");
    if (foot) { foot.hidden = false; }
    bar.hidden = false;
  }

  /* ---- the card: now, the next two periods, whether an alert is in effect, when it was updated ---- */
  function drawNow(n, name) {
    var box = card.querySelector("[data-wx-now]");
    if (!box) { return; }
    var more = [];
    if (n.feels !== null && n.feels !== undefined) { more.push("Feels like " + n.feels + "\u00B0."); }
    if (n.wind === 0) { more.push("Wind calm."); }
    else if (n.wind) {
      more.push("Wind " + (n.wind_from ? "from the " + n.wind_from + ", " : "") + n.wind + " mph" + (n.gust ? ", gusts to " + n.gust : "") + ".");
    }
    if (n.humidity !== null && n.humidity !== undefined) { more.push("Humidity " + n.humidity + "%."); }
    var temp = add(el("p", "wx-temp"), String(n.temp), el("span", "wx-deg", "\u00B0F"));
    add(box, art(name, "wx-now-art", "wx-now-i"), temp, el("p", "wx-sky", n.text || "Now"),
        more.length ? el("p", "wx-more", more.join(" ")) : null);
    box.hidden = false;
  }
  function drawPeriods(periods) {
    var box = card.querySelector("[data-wx-periods]");
    if (!box) { return; }
    periods.forEach(function (p) {
      var li = el("li", "wx-period");
      var head = add(el("p", "wx-period-head"), el("span", "wx-period-name", p.name),
                     el("span", "wx-period-temp", (p.day ? "High " : "Low ") + p.temp + "\u00B0F"));
      add(li, art(picture(p.icon, p.short, p.day ? "day" : "night"), "wx-period-art", "wx-period-i") || el("span"),
          add(el("div", "wx-period-words"), head, el("p", "wx-period-detail", p.detail || p.short)));
      box.appendChild(li);
    });
    box.hidden = false;
  }

  function show(d) {
    var now = Date.now(), made = time(d && d.made);
    if (!made || now - made > 24 * HOUR || made - now > HOUR) { return; }
    var reading = d.now && time(d.now.time) && now - time(d.now.time) <= 2 * HOUR ? d.now : null;
    var periods = (d.periods || []).filter(function (p) { return time(p.end) > now; }).slice(0, 2);
    var alerts = Array.isArray(d.alerts) ? d.alerts.filter(function (a) { return !a.ends || time(a.ends) > now; }) : null;
    if (bar && alerts && alerts.length) { drawAlerts(alerts, made, now); }
    if (!reading && !periods.length) { return; }
    if (reading) { drawNow(reading, picture(reading.icon, reading.text, hourOf(now, d.ask))); }
    if (periods.length) { drawPeriods(periods); }
    var line = card.querySelector("[data-wx-alertline]");
    if (line && alerts && alerts.length && bar && !bar.hidden) {
      var go = el("a", null, alerts.length === 1 ? alerts[0].event + " in effect" : alerts.length + " weather alerts in effect");
      go.href = "#weather-alerts";
      add(line, drawing("warning"), add(el("span"), go, ": read " + (alerts.length === 1 ? "it" : "them") + " at the top of this page."));
      line.className += " is-on";
      line.hidden = false;
    } else if (line && alerts && now - made <= 3 * HOUR) {
      var names = ((d.ask && d.ask.counties) || []).map(function (c) { return c.name.replace(/ County$/, ""); });
      add(line, drawing("check"), el("span", null, "No weather alerts" + (names.length ? " for " + list(names) + " counties" : "") + "."));
      line.className += " is-clear";
      line.hidden = false;
    }
    var updated = card.querySelector("[data-wx-updated]");
    if (updated) {
      updated.textContent = "Updated " + at(made, now) + "." + (reading ? " Measured at " + reading.where + ", " + reading.miles + " miles away." : "");
    }
    card.hidden = false;
  }

  fetch("weather.json", { cache: "no-cache", credentials: "same-origin" })
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (d) { if (d) { show(d); } })
    .catch(function () { /* no weather to show: the card stays hidden */ });
})();
