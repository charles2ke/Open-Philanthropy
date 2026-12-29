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
