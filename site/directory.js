/* Renders the opportunities, organisations and projects pages. The list's data-listings names the data file. */
(function () {
  "use strict";

  var L = Listings;
  var element = L.element;
  var list = document.querySelector("[data-listings]");
  if (!list) return;

  var KINDS = [
    { kind: "Volunteering", id: "volunteering", heading: "Volunteering roles" },
    { kind: "Internship", id: "internships", heading: "Internships" },
    { kind: "Job", id: "jobs", heading: "Jobs" }
  ];

  function fact(label, value) {
    var line = element("p", "listing-fact");
    line.appendChild(element("strong", "", label + ": "));
    line.appendChild(value.nodeType ? value : document.createTextNode(value));
    return line;
  }

  function startCard(id, title, category, added) {
    var card = element("article", "event-card");
    card.id = id;
    var badges = element("p", "event-badges");
    badges.appendChild(element("span", "event-category", category));
    if (L.isNew(added)) {
      card.classList.add("is-new");
      badges.appendChild(element("span", "badge badge-new", L.t("new")));
    }
    card.appendChild(badges);
    card.appendChild(element("h3", "", title));
    return card;
  }

  function finishCard(card, item, title, links) {
    var actions = element("p", "event-actions");
    links.forEach(function (link) { actions.appendChild(link); });
    actions.appendChild(L.saveButton(card.id, title));
    card.appendChild(actions);
    card.appendChild(L.provenance(item));
  }

  /* An organisation's name, linked to the directory while it is listed there. */
  function organisationName(context, id) {
    var organisation = context.organisations[id];
    if (!organisation) return element("span", "", id);
    return organisation.active ? L.organisationLink(organisation) : element("span", "", organisation.name);
  }

  var renderers = {
    opportunities: function (item, context) {
      var card = startCard("opportunity-" + item.id, item.title, item.kind, item.added);
      var skills = L.labels(context.taxonomy.skills, item.skills);
      var meta = element("p", "event-meta");
      meta.appendChild(organisationName(context, item.organisation));
      meta.appendChild(document.createTextNode(" · " + L.t(item.mode) + " · " + item.location));
      card.appendChild(meta);
      card.appendChild(element("p", "event-description", item.description));
      card.appendChild(fact("Skills", skills.join(", ")));
      card.appendChild(fact("Time", item.commitmentDetail));
      card.appendChild(fact("Requirements", item.requirements));
      finishCard(card, item, item.title, [L.externalLink(item.url, L.t("apply"), item.title)]);
      return { card: card, extra: [item.kind, item.requirements, item.commitmentDetail].concat(skills) };
    },
    organisations: function (item, context) {
      var causes = L.labels(context.taxonomy.causes, item.causes).join(", ");
      var card = startCard("organisation-" + item.id, item.name, causes, item.added);
      card.appendChild(element("p", "event-meta", item.country));
      card.appendChild(element("p", "event-description", item.description));
      finishCard(card, item, item.name, [L.externalLink(item.website, L.t("visit"), item.name)]);
      return { card: card, extra: [] };
    },
    projects: function (item, context) {
      var causes = L.labels(context.taxonomy.causes, item.causes).join(", ");
      var card = startCard("project-" + item.id, item.title, causes, item.added);
      var meta = element("p", "event-meta");
      meta.appendChild(organisationName(context, item.organisation));
      meta.appendChild(document.createTextNode(" · " + item.location));
      card.appendChild(meta);
      card.appendChild(element("p", "event-description", item.description));
      var vetted = element("p", "listing-fact", L.t("vettedBy"));
      vetted.appendChild(L.externalLink(item.vettedBy.url, item.vettedBy.name));
      card.appendChild(vetted);
      item.updates.forEach(function (update) {
        var line = element("p", "listing-fact");
        line.appendChild(element("strong", "", L.t("updates", { period: update.period })));
        line.appendChild(document.createTextNode(update.text + " "));
        line.appendChild(L.externalLink(update.url, "Read the report", item.title));
        card.appendChild(line);
      });
      finishCard(card, item, item.title, [L.externalLink(item.donateUrl, L.t("donate"), item.title)]);
      return {
        card: card,
        extra: [item.vettedBy.name].concat(item.updates.reduce(function (terms, update) {
          return terms.concat(update.period, update.text);
        }, []))
      };
    }
  };

  function isActive(item) {
    return L.parseDate(item.expires) >= L.startOfToday();
  }

  function render(name, listings, organisations, taxonomy) {
    var context = { taxonomy: taxonomy, organisations: {} };
    organisations.organisations.forEach(function (organisation) {
      context.organisations[organisation.id] = {
        id: organisation.id, name: organisation.name, active: isActive(organisation)
      };
    });

    var items = listings[name].filter(isActive).map(function (item) {
      var rendered = renderers[name](item, context);
      var organisation = context.organisations[item.organisation];
      return {
        id: rendered.card.id,
        card: rendered.card,
        text: [item.title || item.name, item.description, item.location || item.country, organisation && organisation.name]
          .concat(rendered.extra, L.labels(taxonomy.causes, item.causes)).join(" "),
        causes: item.causes,
        skills: item.skills,
        kind: item.kind,
        mode: item.mode,
        location: item.location || item.country,
        commitment: item.commitment
      };
    });

    list.replaceChildren();
    if (name === "opportunities") {
      KINDS.forEach(function (group) {
        var members = items.filter(function (item) { return item.kind === group.kind; });
        if (!members.length) return;
        var section = element("section", "listing-group");
        section.id = group.id;
        section.setAttribute("data-group", group.kind);
        section.setAttribute("aria-labelledby", group.id + "-title");
        var heading = element("h2", "", group.heading);
        heading.id = group.id + "-title";
        section.appendChild(heading);
        var grid = element("div", "events-grid");
        members.forEach(function (item) { grid.appendChild(item.card); });
        section.appendChild(grid);
        list.appendChild(section);
      });
    } else {
      items.forEach(function (item) { list.appendChild(item.card); });
    }
    L.setupFilters(document.getElementById("filters"), document.getElementById("results"), list, taxonomy, items);
  }

  var name = list.getAttribute("data-listings");
  Promise.all([L.loadJson(name), L.loadJson("organisations"), L.loadJson("taxonomy")])
    .then(function (data) { render(name, data[0], data[1], data[2]); })
    .catch(function () { L.showFailure(list); });
})();
