const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

test("calendar reminders end on the next calendar day across DST", async () => {
  process.env.TZ = "America/New_York";
  class FixedDate extends Date {
    constructor(...args) {
      super(...(args.length ? args : [2027, 0, 1]));
    }
  }
  function node() {
    return {
      classList: { add() {} },
      addEventListener() {},
      appendChild() {},
      querySelector: node,
      querySelectorAll: () => [],
      replaceChildren() {},
      setAttribute() {}
    };
  }
  const blobs = [];
  const events = [
    { id: "single", start: "2027-11-07" },
    { id: "multiple", start: "2027-11-05", end: "2027-11-07" },
    { id: "spring", start: "2027-03-14" }
  ].map((event) => ({
    mode: "remote", title: "Test event", category: "Volunteering", added: "2027-01-01",
    location: "Worldwide", organizer: "Example", description: "Test",
    url: "https://example.org/", ...event
  }));
  const context = {
    history: { replaceState() {} },
    location: { hash: "", pathname: "/", search: "" },
    window: { addEventListener() {} },
    URLSearchParams,
    Date: FixedDate,
    Blob,
    URL: { createObjectURL(blob) { blobs.push(blob); return "blob:test"; } },
    document: {
      getElementById: node,
      createElement: node,
      createTextNode: node
    },
    fetch: async () => ({ ok: true, json: async () => ({ events }) })
  };
  vm.createContext(context);
  for (const script of ["listings.js", "events.js"]) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, "../site", script), "utf8"), context);
  }
  await new Promise(setImmediate);
  assert.equal(blobs.length, 3);
  const calendars = await Promise.all(blobs.map((blob) => blob.text()));
  assert.match(calendars[0], /DTEND;VALUE=DATE:20270315/);
  assert.match(calendars[1], /DTEND;VALUE=DATE:20271108/);
  assert.match(calendars[2], /DTEND;VALUE=DATE:20271108/);
});

test("event cards retain inactive organisations as plain text", async () => {
  class FixedDate extends Date {
    constructor(...args) {
      super(...(args.length ? args : [2027, 0, 1]));
    }
  }
  function node(tag, text) {
    const children = [];
    let textContent = text || "";
    return {
      tag,
      children,
      classList: { add() {} },
      appendChild(child) { children.push(child); return child; },
      addEventListener() {},
      querySelector() { return this.queried || (this.queried = node("ul")); },
      querySelectorAll() { return []; },
      replaceChildren(...items) { children.splice(0, children.length, ...items); },
      setAttribute(name, value) { (this.attributes || (this.attributes = {}))[name] = value; },
      get textContent() { return textContent + children.map((child) => child.textContent || "").join(""); },
      set textContent(value) { textContent = String(value); children.length = 0; }
    };
  }
  const elements = new Map();
  const organisations = [
    { id: "active", name: "Active Organisation", expires: "2027-12-31" },
    { id: "inactive", name: "Inactive Organisation", expires: "2026-12-31" }
  ];
  const event = {
    id: "multi-organiser", start: "2027-02-01", title: "Test event", category: "Volunteering",
    added: "2027-01-01", mode: "remote", location: "Worldwide",
    organizer: "Active Organisation · Inactive Organisation", organisations: ["active", "inactive"],
    description: "Test", url: "https://example.org/", causes: []
  };
  const listings = {
    parseDate(value) { return new Date(...value.split("-").map(Number).map((part, index) => index === 1 ? part - 1 : part)); },
    startOfToday() { return new Date(2027, 0, 1); },
    daysBetween(from, to) { return Math.round((to - from) / 86400000); },
    formatDate(date) { return date.toISOString().slice(0, 10); },
    element(tag, className, text) { const result = node(tag, text); result.className = className; return result; },
    t(value) { return value; },
    isNew() { return false; },
    organisationLink(organisation) {
      const link = node("a", organisation.name);
      link.href = "./organisations.html#organisation-" + organisation.id;
      return link;
    },
    externalLink(url, label) { const link = node("a", label); link.href = url; return link; },
    saveButton(_id, _title, actions) { actions.appendChild(node("button")); },
    provenance() { return node("p"); },
    labels() { return []; },
    setupFilters() {},
    loadJson(name) {
      return Promise.resolve({
        events: { events: [event], lastReviewed: "2027-01-01" },
        organisations: { organisations },
        taxonomy: { causes: [] }
      }[name]);
    },
    showFailure() {}
  };
  const context = {
    Listings: listings,
    Date: FixedDate,
    Blob,
    URL: { createObjectURL() { return "blob:test"; } },
    document: {
      getElementById(id) { return elements.get(id) || elements.set(id, node("div")).get(id); },
      createElement(tag) { return node(tag); },
      createTextNode(text) { return node("#text", text); }
    }
  };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../site/events.js"), "utf8"), context);
  await new Promise(setImmediate);

  const list = elements.get("events-list");
  const card = list.children.find((child) => child.className === "event-card");
  const organiserMeta = card.children.find((child) => child.className === "event-meta");
  assert.equal(organiserMeta.textContent, "Worldwide · remote · Active Organisation · Inactive Organisation");
  assert.equal(organiserMeta.children[0].href, "./organisations.html#organisation-active");
  assert.equal(organiserMeta.children[2].tag, "#text");
  assert.equal(organiserMeta.children[2].textContent, "Inactive Organisation");
});
