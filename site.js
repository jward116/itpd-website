/* The Police Department site's own script: the Menu and Search panels, the search itself, whether the office is open,
   leaving a page quickly, finding a line in a long table, and opening the part of a page a link points into.
   Nothing is loaded from anywhere else, and nothing a visitor does or types is sent anywhere by this file: the search
   looks through search-index.js, a list of this site's own words written when the site was built. */
(function () {
  "use strict";

  var each = function (list, fn) { Array.prototype.forEach.call(list, fn); };

  /* ---- the Menu and Search panels: one open at a time; the page behind them rests until they close ---- */
  var root = document.documentElement;
  var page = document.getElementById("page");
  var scrim = document.querySelector(".scrim");
  var still = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var REACH = "a[href], button:not([disabled]), input:not([disabled]):not([type=hidden]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex='-1'])";
  var open = null;                                   /* { panel, button } while a panel is open */

  function seen(el) { return !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length); }
  function reachable(panel) { return Array.prototype.filter.call(panel.querySelectorAll(REACH), seen); }
  function rest(on) {
    if (!page) { return; }
    if (on) { page.setAttribute("inert", ""); } else { page.removeAttribute("inert"); }
  }

  function openPanel(panel, button) {
    if (open && open.panel === panel) { return; }
    if (open) { closePanel(false); }
    panel.hidden = false;
    if (scrim) { scrim.hidden = false; }
    void panel.offsetWidth;                          /* so the panel slides in from where it starts */
    panel.classList.add("is-open");
    if (scrim) { scrim.classList.add("is-open"); }
    root.classList.add("has-drawer");
    button.setAttribute("aria-expanded", "true");
    rest(true);
    open = { panel: panel, button: button };
    var first = panel.querySelector("[data-first]") || reachable(panel)[0];
    if (first) { first.focus(); }
    if (panel.id === "site-search") { loadWords(); }
  }

  function closePanel(giveBack) {
    if (!open) { return; }
    var panel = open.panel, button = open.button;
    open = null;
    panel.classList.remove("is-open");
    if (scrim) { scrim.classList.remove("is-open"); }
    root.classList.remove("has-drawer");
    button.setAttribute("aria-expanded", "false");
    rest(false);
    var hide = function () {
      if (!panel.classList.contains("is-open")) { panel.hidden = true; }
      if (!open && scrim) { scrim.hidden = true; }
    };
    if (still) { hide(); } else { window.setTimeout(hide, 240); }
    if (giveBack) { button.focus(); }
  }

  each(document.querySelectorAll(".rail-btn[aria-controls]"), function (button) {
    var panel = document.getElementById(button.getAttribute("aria-controls"));
    if (!panel) { return; }
    button.addEventListener("click", function () {
      if (open && open.panel === panel) { closePanel(true); } else { openPanel(panel, button); }
    });
  });
  each(document.querySelectorAll("[data-panel-close]"), function (el) {
    el.addEventListener("click", function () { closePanel(true); });
  });
  each(document.querySelectorAll(".drawer"), function (panel) {
    /* a link in a panel closes it, so a link to a part of this same page shows that part */
    panel.addEventListener("click", function (e) {
      var a = e.target.closest ? e.target.closest("a[href]") : null;
      if (a && open) { closePanel(false); }
    });
  });
  document.addEventListener("keydown", function (e) {
    if (!open) { return; }
    if (e.key === "Escape" || e.key === "Esc") {
      e.preventDefault();
      closePanel(true);
      return;
    }
    if (e.key !== "Tab") { return; }
    /* Tab goes round the panel, every link and box in it, and does not leave it (whatever the browser's own rule for
       which things Tab stops on) */
    var list = reachable(open.panel);
    if (!list.length) { return; }
    e.preventDefault();
    var i = list.indexOf(document.activeElement);
    var next = e.shiftKey ? (i <= 0 ? list.length - 1 : i - 1) : (i === -1 || i === list.length - 1 ? 0 : i + 1);
    list[next].focus();
  });

  /* ---- the search: this site's own words, looked through in the browser ---- */
  var searchPanel = document.getElementById("site-search");
  var box = document.getElementById("search-box");
  var found = document.getElementById("search-results");
  var count = document.getElementById("search-count");
  var words = null, asked = false;

  function fold(s) {
    s = String(s || "").toLowerCase();
    return s.normalize ? s.normalize("NFD").replace(/[\u0300-\u036f]/g, "") : s;
  }
  function loadWords() {
    if (words) { look(); return; }
    if (asked || !searchPanel) { return; }
    asked = true;
    count.textContent = "Opening the list of pages\u2026";
    var src = searchPanel.getAttribute("data-index") || "search-index.js";
    if (window.location.protocol === "file:") { src = src.split("?")[0]; }
    var s = document.createElement("script");
    s.src = src;
    s.onload = function () { ready(window.ITPD_SEARCH); };
    s.onerror = function () { asked = false; count.textContent = "The search could not be opened here. Every page is on the site map."; };
    document.head.appendChild(s);
  }
  function ready(list) {
    if (!list || !list.pages) { count.textContent = "The search could not be opened here. Every page is on the site map."; return; }
    list.pages.forEach(function (p) {
      p.ft = fold(p.t);
      p.fd = fold(p.d);
      p.s = p.s || [];
      p.s.forEach(function (s) { s.fh = fold(s.h); s.fx = fold(s.x); });
    });
    words = list;
    look();
  }
  function wordsOf(q) {
    return fold(q).split(/\s+/).map(function (w) { return w.replace(/^[^a-z0-9$]+|[^a-z0-9%]+$/g, ""); }).filter(Boolean);
  }
  function startOf(w) {                              /* a word, found where a word starts: "tip" finds "tips" but not "multiple" */
    return new RegExp("(^|[^a-z0-9])" + w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  }
  function at(text, re) {
    var m = re.exec(text);
    return m ? m.index + m[1].length : -1;
  }
  function find(q) {
    var ws = wordsOf(q);
    if (!ws.length) { return null; }
    var res = ws.map(startOf);
    var hits = [];
    words.pages.forEach(function (p) {
      var everyWord = res.every(function (re) {
        return at(p.ft, re) !== -1 || at(p.fd, re) !== -1 || p.s.some(function (s) { return at(s.fh, re) !== -1 || at(s.fx, re) !== -1; });
      });
      if (!everyWord) { return; }
      var score = 0, best = null, bestScore = 0;
      res.forEach(function (re) {
        if (at(p.ft, re) !== -1) { score += 12; }
        if (at(p.fd, re) !== -1) { score += 4; }
      });
      p.s.forEach(function (s) {
        var here = 0, all = true;
        res.forEach(function (re) {
          var h = at(s.fh, re) !== -1, x = at(s.fx, re) !== -1;
          if (h) { here += 6; }
          if (x) { here += 2; }
          if (!h && !x) { all = false; }
        });
        if (all) { here += 5; }
        if (here > bestScore) { bestScore = here; best = s; }
      });
      hits.push({ p: p, s: best, score: score + bestScore });
    });
    hits.sort(function (a, b) { return b.score - a.score; });
    return { res: res, hits: hits.slice(0, 12), total: hits.length };
  }
  function excerpt(text, res) {
    var f = fold(text), first = -1;
    res.forEach(function (re) { var i = at(f, re); if (i !== -1 && (first === -1 || i < first)) { first = i; } });
    if (first === -1) { first = 0; }
    var from = Math.max(0, first - 70), to = Math.min(text.length, from + 190);
    if (from > 0) { var sp = text.indexOf(" ", from); if (sp !== -1 && sp < first) { from = sp + 1; } }
    if (to < text.length) { var back = text.lastIndexOf(" ", to); if (back > first) { to = back; } }
    return (from > 0 ? "\u2026" : "") + text.slice(from, to) + (to < text.length ? "\u2026" : "");
  }
  function marked(el, text, res) {                   /* the words that were asked for, marked; built as text, never as markup */
    var f = fold(text), pos = 0;
    while (pos < text.length) {
      var next = -1, len = 0;
      res.forEach(function (re) {
        var m = re.exec(f.slice(pos));
        if (m) {
          var i = pos + m.index + m[1].length, l = m[0].length - m[1].length;
          if (next === -1 || i < next) { next = i; len = l; }
        }
      });
      if (next === -1 || len === 0) { break; }
      if (next > pos) { el.appendChild(document.createTextNode(text.slice(pos, next))); }
      var mark = document.createElement("mark");
      mark.textContent = text.slice(next, next + len);
      el.appendChild(mark);
      pos = next + len;
    }
    if (pos < text.length) { el.appendChild(document.createTextNode(text.slice(pos))); }
  }
  function look() {
    if (!words || !box) { return; }
    while (found.firstChild) { found.removeChild(found.firstChild); }
    var q = box.value.trim();
    var r = find(q);
    if (!r) { count.textContent = "Type a word or two, such as tip, citation, fingerprints or plates."; return; }
    if (!r.total) { count.textContent = "Nothing on this site matches \u201c" + q + "\u201d. Try another word, or see the site map."; return; }
    count.textContent = (r.total === 1 ? "1 page matches." : r.total + " pages match.") + (r.total > r.hits.length ? " The first " + r.hits.length + " are shown." : "");
    r.hits.forEach(function (h) {
      var li = document.createElement("li");
      var a = document.createElement("a");
      a.href = h.p.u + (h.s && h.s.a ? "#" + h.s.a : "");
      var title = document.createElement("span");
      title.className = "result-title";
      title.textContent = h.p.t;
      a.appendChild(title);
      if (h.s && h.s.h && h.s.fh !== h.p.ft) {
        var part = document.createElement("span");
        part.className = "result-part";
        part.textContent = h.s.h;
        a.appendChild(part);
      }
      var text = (h.s && h.s.x) || h.p.d;
      if (text) {
        var line = document.createElement("span");
        line.className = "result-words";
        marked(line, excerpt(text, r.res), r.res);
        a.appendChild(line);
      }
      li.appendChild(a);
      found.appendChild(li);
    });
  }
  if (box) {
    box.addEventListener("input", look);
    var searchForm = box.form;
    if (searchForm) {
      searchForm.addEventListener("submit", function (e) {
        e.preventDefault();
        var first = found.querySelector("a");
        if (first) { first.focus(); }
      });
    }
  }

  /* ---- is the office open: from the office hours on the page, by the clock in the Tribe's own time zone ---- */
  function officeNow() {
    var b = document.body.dataset;
    if (!b.open || !b.close || !b.days) { return null; }
    var parts;
    try {
      parts = new Intl.DateTimeFormat("en-US", { timeZone: b.zone || "America/Chicago", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date());
    } catch (err) { return null; }
    var got = {};
    parts.forEach(function (p) { got[p.type] = p.value; });
    var day = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 }[got.weekday];
    var now = parseInt(got.hour, 10) * 60 + parseInt(got.minute, 10);
    function mins(t) { var s = t.split(":"); return parseInt(s[0], 10) * 60 + parseInt(s[1], 10); }
    var days = b.days.split(",").map(function (d) { return parseInt(d, 10); });
    return { open: days.indexOf(day) !== -1 && now >= mins(b.open) && now < mins(b.close) };
  }
  function showStatus() {
    var state = officeNow();
    if (!state) { return; }
    each(document.querySelectorAll("[data-status]"), function (el) {
      el.classList.toggle("is-open", state.open);
      el.classList.toggle("is-closed", !state.open);
      el.textContent = state.open ? el.getAttribute("data-open-text") : el.getAttribute("data-closed-text");
    });
  }
  showStatus();
  window.setInterval(showStatus, 60000);

  /* ---- leave a page quickly: the button, or the Escape key twice ---- */
  var exit = document.querySelector("[data-exit]");
  if (exit) {
    var go = function () { window.location.replace(exit.getAttribute("data-exit")); };
    exit.addEventListener("click", go);
    var last = 0;
    document.addEventListener("keydown", function (e) {
      if (e.key !== "Escape") { return; }
      var t = Date.now();
      if (t - last < 1200) { go(); }
      last = t;
    });
  }

  /* ---- find a line in a long table ---- */
  each(document.querySelectorAll("[data-filter]"), function (input) {
    var table = document.querySelector(input.getAttribute("data-filter"));
    var shown = document.querySelector(input.getAttribute("data-count") || "#none");
    if (!table) { return; }
    var rows = Array.prototype.slice.call(table.querySelectorAll("tbody tr"));
    function run() {
      var ws = input.value.toLowerCase().split(/\s+/).filter(Boolean);
      var n = 0;
      rows.forEach(function (row) {
        var text = row.textContent.toLowerCase();
        var hit = ws.every(function (w) { return text.indexOf(w) !== -1; });
        row.hidden = !hit;
        if (hit) { n += 1; }
      });
      if (shown) { shown.textContent = ws.length ? n + " of " + rows.length + " lines match" : rows.length + " lines"; }
    }
    input.addEventListener("input", run);
    run();
  });

  /* ---- a link into a part that is folded shut opens it ---- */
  function openTarget() {
    var id = decodeURIComponent(window.location.hash.slice(1));
    if (!id) { return; }
    var el = document.getElementById(id);
    while (el) {
      if (el.tagName === "DETAILS") { el.open = true; }
      el = el.parentElement;
    }
    /* a folded list that belongs to the heading a link points at */
    each(document.querySelectorAll("details[data-open-with]"), function (d) {
      if (d.getAttribute("data-open-with") === id) { d.open = true; }
    });
  }
  window.addEventListener("hashchange", openTarget);
  openTarget();

  /* ---- print ---- */
  each(document.querySelectorAll("[data-print]"), function (b) {
    b.addEventListener("click", function () { window.print(); });
  });
})();
