/* The forms on the Police Department site: a tip, a request for a report or for records, a security check, a
   complaint, a question or request. A form is sent to this site's own server and nowhere else. If the page was opened
   as a file, or the copy of the site has no department server behind it (a copy on static hosting), the form says so
   at its top and gives the phone number and the email address; and a form that cannot be sent says so, "Nothing was
   sent", instead of pretending it was. It never fails silently. */
(function () {
  "use strict";

  function each(list, fn) { Array.prototype.forEach.call(list, fn); }

  /* is the department's server behind this copy of the site? It marks every answer with X-ITPD-Inbox: on; a copy on
     static hosting does not. Asked once, of this same page only (a HEAD request: nothing is sent, nothing fails). */
  function noServer(forms) {
    each(forms, function (form) {
      if (form.querySelector(".form-offline")) { return; }
      var note = document.createElement("p");
      note.className = "form-offline";
      note.setAttribute("role", "note");
      var strong = document.createElement("strong");
      strong.textContent = "This copy of the site cannot send forms to the department. ";
      note.appendChild(strong);
      note.appendChild(document.createTextNode("Nothing you type here will be sent. " + (form.getAttribute("data-fallback") || "Please call the department instead.")));
      var head = form.querySelector("h2");
      form.insertBefore(note, head ? head.nextSibling : form.firstChild);
    });
  }
  var sendable = document.querySelectorAll("form[data-send]");
  if (sendable.length) {
    if (window.location.protocol === "file:") {
      noServer(sendable);
    } else {
      fetch(window.location.pathname, { method: "HEAD", cache: "no-store" })
        .then(function (r) { if (r.headers.get("X-ITPD-Inbox") !== "on") { noServer(sendable); } })
        .catch(function () { noServer(sendable); });
    }
  }

  each(document.querySelectorAll("form[data-send]"), function (form) {
    var problem = form.querySelector("[data-problem]");
    var done = document.querySelector(form.getAttribute("data-done"));
    var button = form.querySelector("button[type=submit]");

    /* a part of the form that shows only for one answer: data-when="name=value" */
    function sync() {
      each(form.querySelectorAll("[data-when]"), function (part) {
        var pair = part.getAttribute("data-when").split("=");
        var picked = form.querySelector('[name="' + pair[0] + '"]:checked');
        var on = !!picked && picked.value === pair[1];
        part.hidden = !on;
        each(part.querySelectorAll("input, select, textarea"), function (el) { el.disabled = !on; });
      });
    }
    form.addEventListener("change", sync);
    sync();

    function clearErrors() {
      each(form.querySelectorAll(".field.bad"), function (f) { f.classList.remove("bad"); });
      each(form.querySelectorAll(".error[data-made]"), function (e) { e.parentNode.removeChild(e); });
      each(form.querySelectorAll("[aria-invalid]"), function (el) { el.removeAttribute("aria-invalid"); });
      if (problem) { problem.hidden = true; problem.textContent = ""; }
    }

    function mark(name, words) {
      var el = form.querySelector('[name="' + name + '"]');
      if (!el) { return null; }
      var field = el.closest(".field") || el.closest("fieldset");
      if (field && !field.querySelector(".error[data-made]")) {
        field.classList.add("bad");
        var p = document.createElement("p");
        p.className = "error";
        p.setAttribute("data-made", "");
        p.textContent = words;
        field.appendChild(p);
      }
      el.setAttribute("aria-invalid", "true");
      return el;
    }

    function say(words) {
      if (!problem) { return; }
      problem.textContent = words;
      problem.hidden = false;
      problem.focus();
    }

    form.addEventListener("submit", function (e) {
      e.preventDefault();
      clearErrors();
      var first = null;
      each(form.querySelectorAll("[required]"), function (el) {
        if (el.disabled) { return; }
        var empty = el.type === "radio" ? !form.querySelector('[name="' + el.name + '"]:checked') : !String(el.value || "").trim();
        if (empty) {
          var made = mark(el.name, el.type === "radio" ? "Please choose one." : "Please fill this in.");
          first = first || made;
        }
      });
      if (first) {
        say("Some parts still need an answer. They are marked below.");
        return;
      }
      var body = {};
      each(form.elements, function (el) {
        if (!el.name || el.disabled) { return; }
        if (el.type === "radio" || el.type === "checkbox") {
          if (el.checked) { body[el.name] = el.value; }
        } else {
          body[el.name] = el.value;
        }
      });
      var fallback = form.getAttribute("data-fallback") || "Please call the department instead.";
      if (window.location.protocol === "file:") {
        say("This copy of the site was opened as a file, so it cannot reach the department's inbox. " + fallback);
        return;
      }
      button.disabled = true;
      fetch(form.getAttribute("data-send"), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
        .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); })
        .then(function (res) {
          button.disabled = false;
          if (res.ok && res.j.ref) {
            form.hidden = true;
            form.reset();
            sync();
            done.querySelector("[data-ref]").textContent = res.j.ref;
            done.hidden = false;
            done.focus();
            done.scrollIntoView({ block: "start" });
            return;
          }
          var el = res.j.field ? mark(res.j.field, res.j.error) : null;
          say(res.j.error || ("The form could not be sent. " + fallback));
          if (el) { el.focus(); }
        })
        .catch(function () {
          button.disabled = false;
          say("The form could not reach the department's inbox. Nothing was sent. " + fallback);
        });
    });

    /* send another: put the form back */
    if (done) {
      each(done.querySelectorAll("[data-again]"), function (b) {
        b.addEventListener("click", function () {
          done.hidden = true;
          form.hidden = false;
          var firstBox = form.querySelector("input:not([type=hidden]):not(.trap input), select, textarea");
          if (firstBox) { firstBox.focus(); }
        });
      });
    }
  });
})();
