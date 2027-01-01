/* Shared helpers for every page that lists events, opportunities, organisations or projects. */
var Listings = (function () {
  "use strict";

  var NEW_DAYS = 7;
  var DAY_MS = 24 * 60 * 60 * 1000;
  var SAVED_KEY = "open-philanthropy:saved";

  // To translate the scripts, add a language here and set <html lang> on the translated pages.
  var STRINGS = {
    en: {
      added: "Added {date}",
      apply: "Apply or learn more",
      donate: "Donate",
      ends: "Ends {date}",
      expires: "Listed until {date}",
      external: "(external site)",
      failed: "Listings could not be loaded. Please try again later.",
      "in-person": "In person",
      hybrid: "In person or online",
      lastChecked: "Last checked {date}",
      learnMore: "Learn more",
      "new": "New",
      noMatches: "Nothing matches these filters. Try fewer filters or a broader search.",
      none: "Nothing is listed right now. Check back next week.",
      remote: "Remote",
      results: "Showing {shown} of {total}",
      save: "Save",
      saveFailed: "Could not update saved items. Check your browser's storage settings and try again.",
      source: "Source: ",
      updates: "Reported impact ({period}): ",
      vettedBy: "Vetted by ",
      visit: "Visit website"
    }
  };

  function t(key, values) {
    var lang = String(document.documentElement && document.documentElement.lang || "en").split("-")[0];
    var text = (STRINGS[lang] || STRINGS.en)[key] || STRINGS.en[key] || key;
    return text.replace(/\{(\w+)\}/g, function (match, name) {
      return values && name in values ? values[name] : match;
    });
  }

  function parseDate(value) {
    var parts = String(value).split("-").map(Number);
    return new Date(parts[0], parts[1] - 1, parts[2]);
  }

  function startOfToday() {
    var now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), now.getDate());
  }

  function daysBetween(from, to) {
    return Math.round((to - from) / DAY_MS);
  }

  function formatDate(date) {
    return date.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
  }

  function isNew(added) {
    return daysBetween(parseDate(added), startOfToday()) < NEW_DAYS;
  }

  function element(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function safeUrl(url) {
    return /^https:\/\//i.test(url) ? url : null;
  }

  function hostname(url) {
    return url.replace(/^https:\/\/(www\.)?/i, "").split(/[/?#]/)[0];
  }

  /* A link to another website, labelled as external. `context` tells screen reader users what it is about. */
  function externalLink(url, label, context) {
    if (!safeUrl(url)) return element("span", "", label);
    var link = element("a", "text-link", label);
    link.href = url;
    link.rel = "external noopener";
    if (context) link.appendChild(element("span", "visually-hidden", ": " + context));
    link.appendChild(document.createTextNode(" "));
    link.appendChild(element("span", "external-note", t("external")));
    return link;
  }

  function organisationLink(organisation) {
    var link = element("a", "", organisation.name);
    link.href = "./organisations.html#organisation-" + organisation.id;
    return link;
  }

  /* The trust line shown on every listing. */
  function provenance(listing) {
    var line = element("p", "listing-provenance");
    line.appendChild(document.createTextNode(t("source")));
    line.appendChild(externalLink(listing.source, hostname(listing.source)));
    var dates = [t("added", { date: formatDate(parseDate(listing.added)) })];
    if (listing.lastChecked) dates.push(t("lastChecked", { date: formatDate(parseDate(listing.lastChecked)) }));
    dates.push(t(listing.ends ? "ends" : "expires", { date: formatDate(parseDate(listing.ends || listing.expires)) }));
    line.appendChild(document.createTextNode(" · " + dates.join(" · ")));
    return line;
  }

  function normalise(value) {
    return String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
  }

  /*
   * True when an item passes every filter that is set. Items have: text, causes,
   * skills, kind, mode, location, commitment and, for events, start and end
   * (YYYY-MM-DD, so they can be compared as text).
   */
  function matches(item, filters) {
    if (filters.from && filters.to && filters.from > filters.to) return false;
    var text = normalise([item.text, item.mode && t(item.mode)].filter(Boolean).join(" "));
    var words = normalise(filters.q).split(/\s+/);
    if (!words.every(function (word) { return text.indexOf(word) !== -1; })) return false;
    if (filters.cause && item.causes.indexOf(filters.cause) === -1) return false;
    if (filters.skill && item.skills.indexOf(filters.skill) === -1) return false;
    if (filters.kind && item.kind !== filters.kind) return false;
    if (filters.commitment && item.commitment !== filters.commitment) return false;
    if (filters.mode && item.mode !== filters.mode && item.mode !== "hybrid") return false;
    if (filters.location && normalise(item.location) !== normalise("Worldwide") &&
        normalise(item.location).indexOf(normalise(filters.location)) === -1) return false;
    if (filters.from && item.end < filters.from) return false;
    if (filters.to && item.start > filters.to) return false;
    return true;
  }

  function readSaved() {
    try {
      var saved = JSON.parse(localStorage.getItem(SAVED_KEY) || "[]");
      return Array.isArray(saved) ? saved : [];
    } catch (error) {
      return [];
    }
  }

  /* Saves or removes a bookmark. Returns false when the browser blocks storage. */
  function setSaved(id, save) {
    var saved = readSaved().filter(function (other) { return other !== id; });
    if (save) saved.push(id);
    try {
      localStorage.setItem(SAVED_KEY, JSON.stringify(saved));
      return true;
    } catch (error) {
      return false;
    }
  }

  function saveButton(id, title, actions) {
    var button = element("button", "save-button", t("save"));
    var error = element("span");
    error.setAttribute("role", "alert");
    button.type = "button";
    button.appendChild(element("span", "visually-hidden", ": " + title));
    button.setAttribute("aria-pressed", String(readSaved().indexOf(id) !== -1));
    actions.appendChild(button);
    actions.appendChild(error);
    button.addEventListener("click", function () {
      var save = button.getAttribute("aria-pressed") !== "true";
      if (!setSaved(id, save)) {
        error.textContent = t("saveFailed");
        return;
      }
      error.textContent = "";
      button.setAttribute("aria-pressed", String(save));
      button.dispatchEvent(new CustomEvent("savedchange", { bubbles: true }));
    });
    return button;
  }

  function fillOptions(form, taxonomy) {
    form.querySelectorAll("select[data-options]").forEach(function (select) {
      (taxonomy[select.getAttribute("data-options")] || []).forEach(function (entry) {
        var option = element("option", "", entry.label);
        option.value = entry.id;
        select.appendChild(option);
      });
    });
  }

  function labels(entries, ids) {
    return (ids || []).map(function (id) {
      var entry = (entries || []).filter(function (other) { return other.id === id; })[0];
      return entry ? entry.label : id;
    });
  }

  /*
   * Connects a filter form to its cards. `items` is a list of { card, id, ... }
   * accepted by matches(). Filters are kept in the address so a view can be shared.
   */
  function setupFilters(form, status, list, taxonomy, items) {
    var fields = Array.from(form.querySelectorAll("[name]"));
    var empty = element("p", "events-empty", t(items.length ? "noMatches" : "none"));
    var navigationVersion = 0;
    var resetVersion = 0;
    list.appendChild(empty);
    fillOptions(form, taxonomy);

    function apply() {
      var filters = {};
      fields.forEach(function (field) {
        filters[field.name] = field.type === "checkbox" ? field.checked : field.value;
      });
      var saved = readSaved();
      var shown = 0;
      items.forEach(function (item) {
        var visible = matches(item, filters) && (!filters.saved || saved.indexOf(item.id) !== -1);
        item.card.hidden = !visible;
        if (visible) shown += 1;
      });
      list.querySelectorAll("[data-group]").forEach(function (group) {
        group.hidden = !group.querySelector(".event-card:not([hidden])");
      });
      empty.hidden = shown > 0;
      status.textContent = t("results", { shown: shown, total: items.length });
      return filters;
    }

    function update() {
      var filters = apply();
      var query = new URLSearchParams();
      Object.keys(filters).forEach(function (name) {
        if (filters[name]) query.set(name, filters[name] === true ? "1" : filters[name]);
      });
      var search = query.toString();
      var hash = location.hash;
      var target = items.filter(function (item) { return item.id === hash.slice(1); })[0];
      if (target && target.card.hidden) hash = "";
      history.replaceState(null, "", location.pathname + (search ? "?" + search : "") + hash);
    }

    /* Shows the listing named in the address, clearing the filters if they hide it. */
    function showTarget() {
      var id = location.hash.slice(1);
      var target = items.filter(function (item) { return item.id === id; })[0];
      if (!target) return;
      if (target.card.hidden) {
        form.reset();
      }
      setTimeout(function () { target.card.scrollIntoView(); });
    }

    function restoreFromAddress() {
      var query = new URLSearchParams(location.search);
      fields.forEach(function (field) {
        if (field.type === "checkbox") field.checked = query.has(field.name);
        else field.value = query.get(field.name) || "";
      });
      apply();
    }

    function restoreAfterNavigation() {
      var version = ++navigationVersion;
      setTimeout(function () {
        if (version !== navigationVersion) return;
        restoreFromAddress();
        showTarget();
      });
    }

    restoreFromAddress();

    form.addEventListener("submit", function (event) { event.preventDefault(); });
    form.addEventListener("input", update);
    form.addEventListener("reset", function () {
      var version = ++resetVersion;
      var navigation = navigationVersion;
      setTimeout(function () {
        if (version === resetVersion && navigation === navigationVersion) update();
      });
    });
    list.addEventListener("savedchange", function (event) {
      update();
      // Removing a bookmark can hide the card holding the focused button.
      if (event.target.closest(".event-card").hidden) status.focus();
    });
    window.addEventListener("hashchange", restoreAfterNavigation);
    window.addEventListener("popstate", restoreAfterNavigation);

    form.hidden = false;
    status.hidden = false;
    showTarget();
  }

  function loadJson(name) {
    return fetch("./" + name + ".json", { cache: "no-cache" }).then(function (response) {
      if (!response.ok) throw new Error("HTTP " + response.status);
      return response.json();
    });
  }

  /* Keeps the pre-built listings on the page, if there are any, when loading fails. */
  function showFailure(list) {
    if (list.querySelector(".event-card")) return;
    list.replaceChildren(element("p", "events-empty", t("failed")));
  }

  return {
    daysBetween: daysBetween,
    element: element,
    externalLink: externalLink,
    formatDate: formatDate,
    isNew: isNew,
    labels: labels,
    loadJson: loadJson,
    matches: matches,
    organisationLink: organisationLink,
    parseDate: parseDate,
    provenance: provenance,
    readSaved: readSaved,
    saveButton: saveButton,
    setSaved: setSaved,
    setupFilters: setupFilters,
    showFailure: showFailure,
    startOfToday: startOfToday,
    t: t
  };
})();
