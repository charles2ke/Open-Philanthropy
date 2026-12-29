(function () {
  "use strict";

  var ALERT_DAYS = 14;

  var parseDate = Listings.parseDate;
  var startOfToday = Listings.startOfToday;
  var daysBetween = Listings.daysBetween;
  var formatDate = Listings.formatDate;
  var element = Listings.element;

  var list = document.getElementById("events-list");
  var alertBox = document.getElementById("events-alert");
  var reviewed = document.getElementById("events-reviewed");
  var newCount = document.getElementById("events-new-count");
  var places = document.getElementById("events-places");

  function formatRange(event) {
    var start = parseDate(event.start);
    if (!event.end || event.end === event.start) {
      return formatDate(start);
    }
    return formatDate(start) + " – " + formatDate(parseDate(event.end));
  }

  function whenLabel(days, ongoing) {
    if (ongoing) return "Happening now";
    if (days === 0) return "Today";
    if (days === 1) return "Tomorrow";
    return "In " + days + " days";
  }

  function icsDate(date) {
    var month = String(date.getMonth() + 1).padStart(2, "0");
    var day = String(date.getDate()).padStart(2, "0");
    return date.getFullYear() + month + day;
  }

  function icsText(value) {
    return String(value).replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
  }

  function calendarUrl(event) {
    var start = parseDate(event.start);
    var end = parseDate(event.end || event.start);
    end.setDate(end.getDate() + 1);
    var lines = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//Open Philanthropy//Events//EN",
      "BEGIN:VEVENT",
      "UID:" + event.id + "@open-philanthropy",
      "DTSTAMP:" + new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+/, ""),
      "DTSTART;VALUE=DATE:" + icsDate(start),
      "DTEND;VALUE=DATE:" + icsDate(end),
      "SUMMARY:" + icsText(event.title),
      "DESCRIPTION:" + icsText(event.description + " " + event.url),
      "LOCATION:" + icsText(event.location),
      "BEGIN:VALARM",
      "ACTION:DISPLAY",
      "DESCRIPTION:" + icsText(event.title + " is tomorrow"),
      "TRIGGER:-P1D",
      "END:VALARM",
      "END:VEVENT",
      "END:VCALENDAR"
    ];
    return URL.createObjectURL(new Blob([lines.join("\r\n")], { type: "text/calendar" }));
  }

  function renderOrganisers(event, organisations) {
    var meta = element("p", "event-meta", event.location + " · " + Listings.t(event.mode) + " · ");
    var referenced = (event.organisations || []).map(function (id) {
      return organisations.filter(function (organisation) {
        return organisation.id === id;
      })[0];
    }).filter(Boolean);
    if (!referenced.length) {
      meta.appendChild(document.createTextNode(event.organizer));
      return meta;
    }
    referenced.forEach(function (organisation, index) {
      if (index) meta.appendChild(document.createTextNode(" · "));
      if (parseDate(organisation.expires) >= startOfToday()) {
        meta.appendChild(Listings.organisationLink(organisation));
      } else {
        meta.appendChild(document.createTextNode(organisation.name));
      }
    });
    return meta;
  }

  function renderCard(item, organisations, lastReviewed) {
    var event = item.event;
    var card = element("article", "event-card");
    if (item.isNew) card.classList.add("is-new");
    if (item.isSoon) card.classList.add("is-soon");

    var badges = element("p", "event-badges");
    badges.appendChild(element("span", "event-category", event.category));
    if (item.isNew) badges.appendChild(element("span", "badge badge-new", "New"));
    if (item.isSoon) badges.appendChild(element("span", "badge badge-soon", whenLabel(item.days, item.ongoing)));
    card.appendChild(badges);

    card.appendChild(element("h3", "", event.title));

    var time = element("time", "event-date", formatRange(event));
    time.setAttribute("datetime", event.start);
    card.appendChild(time);

    card.appendChild(renderOrganisers(event, organisations));
    card.appendChild(element("p", "event-description", event.description));

    var actions = element("p", "event-actions");
    actions.appendChild(Listings.externalLink(event.url, Listings.t("learnMore"), event.title));
    var reminder = element("a", "text-link", "Add reminder");
    reminder.href = calendarUrl(event);
    reminder.download = event.id + ".ics";
    reminder.setAttribute("aria-label", "Add reminder: " + event.title);
    actions.appendChild(reminder);
    actions.appendChild(Listings.saveButton("event-" + event.id, event.title));
    card.appendChild(actions);
    card.appendChild(Listings.provenance({
      source: event.url,
      added: event.added,
      lastChecked: lastReviewed > event.added ? lastReviewed : event.added,
      ends: event.end || event.start
    }));

    return card;
  }

  function renderAlert(soon) {
    alertBox.replaceChildren();
    if (!soon.length) {
      alertBox.hidden = true;
      return;
    }
    alertBox.appendChild(element("strong", "", "Coming up soon"));
    var items = element("ul");
    soon.forEach(function (item) {
      var row = element("li");
      var link = element("a", "", item.event.title);
      link.href = "#event-" + item.event.id;
      row.appendChild(link);
      row.appendChild(document.createTextNode(" — " + whenLabel(item.days, item.ongoing).toLowerCase() + " (" + formatRange(item.event) + ")"));
      items.appendChild(row);
    });
    alertBox.appendChild(items);
    alertBox.hidden = false;
  }

  /* Lists in-person events by place, a private alternative to a map. */
  function renderPlaces(items) {
    var groups = {};
    items.forEach(function (item) {
      if (item.event.mode === "remote") return;
      (groups[item.event.location] = groups[item.event.location] || []).push(item.event);
    });
    var names = Object.keys(groups).sort();
    var rows = names.map(function (name) {
      var row = element("li", "", name + " (" + groups[name].length + "): ");
      groups[name].forEach(function (event, index) {
        if (index) row.appendChild(document.createTextNode(", "));
        var link = element("a", "", event.title);
        link.href = "#event-" + event.id;
        row.appendChild(link);
      });
      return row;
    });
    places.querySelector("ul").replaceChildren.apply(places.querySelector("ul"), rows);
    places.hidden = !names.length;
  }

  function render(data, organisations, taxonomy) {
    var today = startOfToday();
    var items = data.events
      .map(function (event) {
        var start = parseDate(event.start);
        var end = parseDate(event.end || event.start);
        var days = daysBetween(today, start);
        var ongoing = start < today && end >= today;
        return {
          event: event,
          start: start,
          end: end,
          days: days,
          ongoing: ongoing,
          isNew: Listings.isNew(event.added),
          isSoon: end >= today && days <= ALERT_DAYS
        };
      })
      .filter(function (item) {
        return item.end >= today;
      })
      .sort(function (a, b) {
        return a.start - b.start;
      });

    list.replaceChildren();
    var entries = items.map(function (item) {
      var event = item.event;
      var card = renderCard(item, organisations, data.lastReviewed);
      card.id = "event-" + event.id;
      list.appendChild(card);
      return {
        id: card.id,
        card: card,
        text: [event.title, event.category, event.location, event.organizer, event.description]
          .concat(Listings.labels(taxonomy.causes, event.causes)).join(" "),
        causes: event.causes || [],
        kind: event.category,
        mode: event.mode,
        location: event.location,
        start: event.start,
        end: event.end || event.start
      };
    });
    renderPlaces(items);
    Listings.setupFilters(
      document.getElementById("filters"), document.getElementById("results"), list, taxonomy, entries
    );

    renderAlert(items.filter(function (item) { return item.isSoon; }));

    var fresh = items.filter(function (item) { return item.isNew; }).length;
    newCount.textContent = fresh ? fresh + " new this week" : "";
    newCount.hidden = !fresh;
    if (data.lastReviewed) {
      reviewed.textContent = "Events are checked and updated every week. Last reviewed " + formatDate(parseDate(data.lastReviewed)) + ".";
    }
  }

  if (!list) return;

  /* Events still work without the organisation directory or the cause names. */
  function optional(name, fallback) {
    return Listings.loadJson(name).catch(function () { return fallback; });
  }

  Promise.all([
    Listings.loadJson("events"),
    optional("organisations", { organisations: [] }),
    optional("taxonomy", {})
  ])
    .then(function (data) { render(data[0], data[1].organisations || [], data[2]); })
    .catch(function () { Listings.showFailure(list); });
})();
