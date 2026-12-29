const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

function load(extras) {
  const context = { document: { documentElement: { lang: "en" } }, ...extras };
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

test("worldwide listings match any location", () => {
  assert.ok(matches(item, { location: "brazil" }));
  assert.ok(!matches(item, { location: "kenya" }));
  assert.ok(matches({ ...item, location: "Worldwide" }, { location: "kenya" }));
});

test("events match when any of their days are in the date range", () => {
  assert.ok(matches(item, { from: "2027-03-05" }));
  assert.ok(matches(item, { to: "2027-03-01" }));
  assert.ok(!matches(item, { from: "2027-03-06" }));
  assert.ok(!matches(item, { to: "2027-02-28" }));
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
