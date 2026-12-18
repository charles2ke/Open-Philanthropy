(function () {
  "use strict";

  var NEW_DAYS = 7;
  var ALERT_DAYS = 14;
  var DAY_MS = 24 * 60 * 60 * 1000;

  var list = document.getElementById("events-list");
  var alertBox = document.getElementById("events-alert");
  var reviewed = document.getElementById("events-reviewed");
  var newCount = document.getElementById("events-new-count");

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

  function element(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function safeUrl(url) {
    return /^https:\/\//.test(url) ? url : null;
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

  function renderCard(item) {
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

    card.appendChild(element("p", "event-meta", event.location + " · " + event.organizer));
    card.appendChild(element("p", "event-description", event.description));

    var actions = element("p", "event-actions");
    var url = safeUrl(event.url);
    if (url) {
      var link = element("a", "text-link", "Learn more");
      link.href = url;
      link.rel = "noopener";
      link.setAttribute("aria-label", "Learn more about " + event.title);
      actions.appendChild(link);
    }
    var reminder = element("a", "text-link", "Add reminder");
    reminder.href = calendarUrl(event);
    reminder.download = event.id + ".ics";
    reminder.setAttribute("aria-label", "Add a calendar reminder for " + event.title);
    actions.appendChild(reminder);
    card.appendChild(actions);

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

  function render(data) {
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
          isNew: daysBetween(parseDate(event.added), today) < NEW_DAYS,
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
    if (!items.length) {
      list.appendChild(element("p", "events-empty", "No upcoming events right now. Check back next week."));
    }
    items.forEach(function (item) {
      var card = renderCard(item);
      card.id = "event-" + item.event.id;
      list.appendChild(card);
    });

    renderAlert(items.filter(function (item) { return item.isSoon; }));

    var fresh = items.filter(function (item) { return item.isNew; }).length;
    newCount.textContent = fresh ? fresh + " new this week" : "";
    newCount.hidden = !fresh;
    if (data.lastReviewed) {
      reviewed.textContent = "Events are checked and updated every week. Last reviewed " + formatDate(parseDate(data.lastReviewed)) + ".";
    }
  }

  if (!list) return;

  fetch("./events.json", { cache: "no-cache" })
    .then(function (response) {
      if (!response.ok) throw new Error("HTTP " + response.status);
      return response.json();
    })
    .then(render)
    .catch(function () {
      list.replaceChildren(element("p", "events-empty", "Events could not be loaded. Please try again later."));
    });
})();
