const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

function load(extras) {
  const context = { document: { documentElement: { lang: "en" } }, URLSearchParams, ...extras };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../site/listings.js"), "utf8"), context);
  return context.Listings;
}

const { matches } = load();
const item = {
  text: "Café tutor for São Paulo students", causes: ["education"], skills: ["people"],
  kind: "Volunteering", mode: "in-person", location: "São Paulo, Brazil", commitment: "weekly",
  start: "2027-03-01", end: "2027-03-05"
};

test("an empty filter matches everything", () => {
  assert.ok(matches(item, {}));
  assert.ok(matches(item, { q: "  ", cause: "", location: "" }));
});

test("search needs every word and ignores case and accents", () => {
  assert.ok(matches(item, { q: "TUTOR cafe sao" }));
  assert.ok(!matches(item, { q: "tutor london" }));
});

test("uppercase HTTPS links are accepted and their hostname is displayed", () => {
  class Node {
    constructor(tagName, text) {
      this.tagName = tagName;
      this.textContent = text || "";
      this.children = [];
    }
    appendChild(child) {
      this.children.push(child);
      this.textContent += child.textContent;
      return child;
    }
  }
  const listings = load({
    document: {
      documentElement: { lang: "en" },
      createElement: (tag) => new Node(tag),
      createTextNode: (text) => new Node("#text", String(text))
    }
  });
  const url = "HTTPS://WWW.Example.org/report";
  assert.equal(listings.externalLink(url, "Visit").tagName, "a");
  const provenance = listings.provenance({ source: url, added: "2026-01-01", expires: "2027-01-01" });
  const link = provenance.children.find((child) => child.tagName === "a");
  assert.ok(link);
  assert.equal(link.textContent, "Example.org (external site)");
});

test("directory search includes displayed commitment details and project updates", async () => {
  class Node {
    constructor(tagName, text) {
      this.tagName = tagName;
      this.textContent = text || "";
      this.children = [];
      this.classList = { add() {} };
      this.nodeType = 1;
    }
    appendChild(child) {
      this.children.push(child);
      this.textContent += child.textContent;
      return child;
    }
    setAttribute() {}
  }

  async function renderedSearchText(name, listing) {
    let captured;
    const list = {
      getAttribute: () => name,
      replaceChildren() { this.children = []; },
      appendChild(child) { (this.children || (this.children = [])).push(child); }
    };
    const listings = {
      element: (tag, className, text) => new Node(tag, text),
      isNew: () => false,
      labels: (_entries, ids) => ids || [],
      t: (key, values) => key === "updates" ? "Reported impact (" + values.period + "): " : key,
      externalLink: (_url, label) => new Node("a", label),
      organisationLink: () => new Node("a"),
      saveButton: (_id, _title, actions) => { actions.appendChild(new Node("button")); },
      provenance: () => new Node("p"),
      parseDate: () => new Date("2099-01-01T00:00:00Z"),
      startOfToday: () => new Date("2026-01-01T00:00:00Z"),
      loadJson: (file) => Promise.resolve(file === name
        ? { [name]: [listing] }
        : file === "organisations" ? { organisations: [] } : { causes: [], skills: [] }),
      setupFilters: (_form, _status, _container, _taxonomy, items) => { captured = items[0].text; }
    };
    const document = {
      documentElement: { lang: "en" },
      querySelector: () => list,
      getElementById: () => new Node("div"),
      createElement: (tag) => new Node(tag),
      createTextNode: (text) => new Node("#text", String(text))
    };
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../site/directory.js"), "utf8"), {
      Listings: listings,
      document,
      Promise
    });
    await new Promise((resolve) => setImmediate(resolve));
    return captured;
  }

  const opportunityText = await renderedSearchText("opportunities", {
    id: "role", title: "Tutor", kind: "Volunteering", added: "2026-01-01", expires: "2099-01-01",
    organisation: "org", skills: [], causes: [], mode: "remote", location: "Worldwide",
    description: "Help students", commitmentDetail: "Two hours weekly", requirements: "Experience",
    commitment: "weekly", url: "https://example.org"
  });
  assert.ok(opportunityText.includes("Two hours weekly"));

  const projectText = await renderedSearchText("projects", {
    id: "project", title: "Clean water", added: "2026-01-01", expires: "2099-01-01",
    organisation: "org", causes: [], location: "Worldwide", description: "Water access",
    vettedBy: { name: "Evaluator", url: "https://example.org" },
    updates: [{ period: "2025", text: "Reached 500 families", url: "https://example.org/report" }],
    donateUrl: "https://example.org/donate"
  });
  assert.ok(projectText.includes("2025"));
  assert.ok(projectText.includes("Reached 500 families"));
});

test("cause, skill, type and time must match", () => {
  assert.ok(matches(item, { cause: "education", skill: "people", kind: "Volunteering", commitment: "weekly" }));
  for (const filter of [{ cause: "health" }, { skill: "design" }, { kind: "Job" }, { commitment: "flexible" }]) {
    assert.ok(!matches(item, filter));
  }
});

test("hybrid listings match both in person and remote", () => {
  assert.ok(!matches(item, { mode: "remote" }));
  assert.ok(matches({ ...item, mode: "hybrid" }, { mode: "remote" }));
  assert.ok(matches({ ...item, mode: "hybrid" }, { mode: "in-person" }));
});

test("search includes the displayed attendance mode", () => {
  assert.ok(matches(item, { q: "in person" }));
  assert.ok(matches({ ...item, mode: "remote" }, { q: "remote" }));
  assert.ok(matches({ ...item, mode: "hybrid" }, { q: "online" }));
});

test("worldwide listings match any location", () => {
  assert.ok(matches(item, { location: "brazil" }));
  assert.ok(!matches(item, { location: "kenya" }));
  assert.ok(matches({ ...item, location: "Worldwide" }, { location: "kenya" }));
  assert.ok(matches({ ...item, location: " worldwide " }, { location: "kenya" }));
});

test("filter updates remove hidden listing hashes but preserve visible and other anchors", () => {
  function run(hash, query) {
    const listeners = {};
    const field = { name: "q", type: "text", value: "", checked: false };
    const card = { hidden: false, scrollIntoView() {} };
    const form = {
      querySelectorAll: (selector) => selector === "[name]" ? [field] : [],
      addEventListener: (name, listener) => { listeners[name] = listener; }
    };
    const list = {
      appendChild() {},
      querySelectorAll: () => [],
      addEventListener() {}
    };
    const status = {};
    let replacedUrl;
    const location = { pathname: "/projects.html", search: "", hash };
    const listings = load({
      document: {
        documentElement: { lang: "en" },
        createElement: () => ({ textContent: "", hidden: false }),
        createTextNode: (text) => ({ nodeType: 3, textContent: text })
      },
      window: { addEventListener() {} },
      setTimeout() {},
      location,
      history: {
        replaceState(_state, _title, url) {
          replacedUrl = url;
          const parsed = new URL(url, "https://example.test");
          location.hash = parsed.hash;
          location.search = parsed.search;
        }
      }
    });
    listings.setupFilters(form, status, list, {}, [{
      id: "project-a", card, text: "clean water", causes: [], skills: [],
      kind: "", mode: "", location: "", commitment: ""
    }]);
    field.value = query || "not found";
    listeners.input();
    return replacedUrl;
  }

  assert.equal(run("#project-a"), "/projects.html?q=not+found");
  assert.equal(run("#project-a", "clean water"), "/projects.html?q=clean+water#project-a");
  assert.equal(run("#about"), "/projects.html?q=not+found#about");
});

test("back navigation restores query controls and reapplies filters", () => {
  const formListeners = {};
  const windowListeners = {};
  const timers = [];
  const field = { name: "q", type: "text", value: "", checked: false };
  let scrolls = 0;
  const card = { hidden: false, scrollIntoView() { scrolls += 1; } };
  const form = {
    querySelectorAll: (selector) => selector === "[name]" ? [field] : [],
    addEventListener: (name, listener) => { formListeners[name] = listener; }
  };
  const list = {
    appendChild() {},
    querySelectorAll: () => [],
    addEventListener() {}
  };
  const status = {};
  const location = { pathname: "/projects.html", search: "?q=missing", hash: "" };
  const replacedUrls = [];
  const listings = load({
    document: {
      documentElement: { lang: "en" },
      createElement: () => ({ textContent: "", hidden: false }),
      createTextNode: (text) => ({ nodeType: 3, textContent: text })
    },
    window: { addEventListener: (name, listener) => { windowListeners[name] = listener; } },
    setTimeout: (callback) => { timers.push(callback); },
    location,
    history: { replaceState(_state, _title, url) { replacedUrls.push(url); } }
  });
  listings.setupFilters(form, status, list, {}, [{
    id: "project-a", card, text: "clean water", causes: [], skills: [],
    kind: "", mode: "", location: "", commitment: ""
  }]);

  assert.equal(field.value, "missing");
  assert.equal(card.hidden, true);

  formListeners.reset();
  field.value = "stale";
  location.search = "?q=water";
  location.hash = "#project-a";
  windowListeners.popstate();
  windowListeners.hashchange();
  assert.equal(field.value, "stale");
  assert.equal(card.hidden, true);
  while (timers.length) timers.shift()();

  assert.equal(field.value, "water");
  assert.equal(card.hidden, false);
  assert.equal(status.textContent, "Showing 1 of 1");
  assert.equal(scrolls, 1);
  assert.equal(replacedUrls.length, 0);
});

test("saved-list changes remove hashes for listings they hide", () => {
  const formListeners = {};
  const listListeners = {};
  const field = { name: "saved", type: "checkbox", checked: false };
  const form = {
    querySelectorAll: (selector) => selector === "[name]" ? [field] : [],
    addEventListener: (name, listener) => { formListeners[name] = listener; }
  };
  const card = { hidden: false };
  const list = {
    appendChild() {},
    querySelectorAll: () => [],
    addEventListener: (name, listener) => { listListeners[name] = listener; }
  };
  const status = { focus() {} };
  const location = { pathname: "/projects.html", search: "", hash: "#project-a" };
  let replacedUrl;
  const listings = load({
    document: {
      documentElement: { lang: "en" },
      createElement: () => ({ textContent: "", hidden: false }),
      createTextNode: (text) => ({ nodeType: 3, textContent: text })
    },
    window: { addEventListener() {} },
    setTimeout() {},
    location,
    history: {
      replaceState(_state, _title, url) {
        replacedUrl = url;
        const parsed = new URL(url, "https://example.test");
        location.hash = parsed.hash;
        location.search = parsed.search;
      }
    }
  });
  listings.setupFilters(form, status, list, {}, [{
    id: "project-a", card, text: "clean water", causes: [], skills: [],
    kind: "", mode: "", location: "", commitment: ""
  }]);
  field.checked = true;
  listListeners.savedchange({ target: { closest: () => ({ hidden: true }) } });
  assert.equal(replacedUrl, "/projects.html?saved=1");
});

test("events match when any of their days are in the date range", () => {
  assert.ok(matches(item, { from: "2027-03-05" }));
  assert.ok(matches(item, { to: "2027-03-01" }));
  assert.ok(!matches(item, { from: "2027-03-06" }));
  assert.ok(!matches(item, { to: "2027-02-28" }));
  assert.ok(!matches(item, { from: "2027-03-04", to: "2027-03-02" }));
});

test("bookmarks are saved, removed and safe when storage is blocked", () => {
  const store = {};
  const listings = load({
    localStorage: { getItem: (key) => store[key] ?? null, setItem: (key, value) => { store[key] = value; } }
  });
  listings.setSaved("event-a", true);
  listings.setSaved("event-a", true);
  listings.setSaved("event-b", true);
  listings.setSaved("event-a", false);
  assert.equal(JSON.stringify(listings.readSaved()), '["event-b"]');
  assert.equal(load().setSaved("event-a", true), false);
  assert.equal(load().readSaved().length, 0);
});

test("save button reports blocked storage and recovers without changing state on failure", () => {
  class Node {
    constructor() {
      this.attributes = {};
      this.children = [];
      this.listeners = {};
      this.textContent = "";
    }
    appendChild(child) { this.children.push(child); child.parentNode = this; }
    setAttribute(name, value) { this.attributes[name] = value; }
    getAttribute(name) { return this.attributes[name]; }
    addEventListener(name, listener) { this.listeners[name] = listener; }
    dispatchEvent(event) { this.events.push(event); }
  }
  let blocked = true;
  let saved = null;
  const listings = load({
    document: {
      documentElement: { lang: "en" },
      createElement: () => new Node()
    },
    localStorage: {
      getItem: () => { if (blocked) throw new Error("blocked"); return saved; },
      setItem: (_key, value) => { if (blocked) throw new Error("blocked"); saved = value; }
    },
    CustomEvent: class { constructor(type, options) { this.type = type; this.bubbles = options.bubbles; } }
  });
  const actions = new Node();
  const button = listings.saveButton("event-a", "Event A", actions);
  const error = actions.children[1];
  button.events = [];
  const click = () => button.listeners.click();

  assert.equal(actions.children[0], button);
  assert.equal(error.getAttribute("role"), "alert");
  assert.equal(error.textContent, "");
  assert.equal(error.parentNode, actions);
  click();
  assert.equal(button.getAttribute("aria-pressed"), "false");
  assert.match(error.textContent, /could not update saved items/i);
  assert.equal(button.events.length, 0);

  blocked = false;
  click();
  assert.equal(button.getAttribute("aria-pressed"), "true");
  assert.equal(error.textContent, "");
  assert.equal(button.events.length, 1);
  assert.equal(button.events[0].type, "savedchange");
  assert.equal(button.events[0].bubbles, true);

  blocked = true;
  click();
  assert.equal(button.getAttribute("aria-pressed"), "true");
  assert.match(error.textContent, /could not update saved items/i);
  assert.equal(button.events.length, 1);

  blocked = false;
  click();
  assert.equal(button.getAttribute("aria-pressed"), "false");
  assert.equal(error.textContent, "");
  assert.equal(button.events.length, 2);
});
