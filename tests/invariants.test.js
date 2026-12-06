"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  SECTION_LABELS,
  FORMAT_LABELS,
  isHttpUrl,
  validateEntry,
  loadCatalog
} = require("../src/data.js");

const catalog = loadCatalog();
const { subjects, entries, byId } = catalog;

test("I1: every entry format is a known FORMAT_LABELS key", () => {
  assert.ok(entries.length > 0, "catalog has entries");

  for (const entry of entries) {
    assert.ok(
      Object.hasOwn(FORMAT_LABELS, entry.format),
      `entry ${entry.anchor} has unknown format "${entry.format}"`
    );
  }
});

test("I2: anchors are globally unique", () => {
  const seen = new Set();

  for (const entry of entries) {
    assert.ok(
      !seen.has(entry.anchor),
      `duplicate anchor ${entry.anchor}`
    );

    assert.match(
      entry.anchor,
      /^entry-[a-z][a-z0-9-]*-\d+$/u,
      `anchor ${entry.anchor} is not of the form entry-<subject>-<n>`
    );

    seen.add(entry.anchor);
  }

  assert.equal(seen.size, entries.length);
});

test("I3: every related subject resolves", () => {
  for (const subject of subjects) {
    for (const id of subject.see) {
      assert.ok(
        byId.has(id),
        `${subject.id} points at unknown related subject "${id}"`
      );
    }
  }
});

test("I4: loadCatalog is deterministic", () => {
  const a = JSON.stringify(loadCatalog());
  const b = JSON.stringify(loadCatalog());

  assert.equal(a, b, "two loads produced different output");
});

test("I5: isHttpUrl accepts http(s) and rejects everything else", () => {
  const good = [
    "https://example.com",
    "http://example.com/path?q=1#frag",
    "https://host:8080/a/b"
  ];

  const bad = [
    "",
    "   ",
    "not a url",
    "ftp://example.com",
    "file:///etc/passwd",
    "javascript:alert(1)",
    "https://ex ample.com",
    "https://\u0000x",
    "https://\t",
    "https://user:pass@host/",
    "https://user@host/"
  ];

  for (const url of good) {
    assert.ok(isHttpUrl(url), `should accept "${url}"`);
  }

  for (const url of bad) {
    assert.ok(!isHttpUrl(url), `should reject "${url}"`);
  }
});

test("I6: validateEntry accepts a well-formed entry and flags missing fields", () => {
  const base = {
    section: "books",
    type: "book",
    title: "A Title",
    url: "https://example.com/book",
    why: "A reason."
  };

  assert.deepEqual(
    validateEntry({ ...base }, "test"),
    [],
    "a valid entry yields no errors"
  );

  for (const field of ["section", "type", "title", "url", "why"]) {
    const broken = { ...base };
    delete broken[field];

    assert.ok(
      validateEntry(broken, "test").some(
        message => message.includes(`"${field}" must be`)
      ),
      `missing "${field}" should be reported`
    );
  }
});
