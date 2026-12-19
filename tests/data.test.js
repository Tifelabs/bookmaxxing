
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  isDate,
  isLocalImage,
  validateEntry
} = require("../src/data.js");

const baseEntry = {
  section: "books",
  type: "book",
  title: "A Title",
  url: "https://example.com/book",
  why: "A useful resource."
};

test("D1: isDate accepts real ISO calendar dates", () => {
  const valid = [
    "2026-01-01",
    "2026-06-15",
    "2026-12-31",
    "2024-02-29"
  ];

  for (const date of valid) {
    assert.equal(isDate(date), true, `should accept ${date}`);
  }
});

test("D2: isDate rejects invalid dates", () => {
  const invalid = [
    "",
    "2026",
    "26-01-01",
    "2026-13-01",
    "2026-02-30",
    "2025-02-29",
    "2026-00-10",
    "2026-01-00",
    "2026/01/01",
    "not-a-date",
    null,
    20260101
  ];

  for (const date of invalid) {
    assert.equal(isDate(date), false, `should reject ${date}`);
  }
});

test("D3: isLocalImage accepts safe image paths", () => {
  const valid = [
    "images/book.webp",
    "images/cover.png",
    "images/x/post-01.jpg",
    "images/badges/new-static.png"
  ];

  for (const image of valid) {
    assert.equal(
      isLocalImage(image),
      true,
      `should accept ${image}`
    );
  }
});

test("D4: isLocalImage rejects unsafe paths", () => {
  const invalid = [
    "",
    "../images/book.png",
    "images/../secret.png",
    "images/../../secret.png",
    "images//book.png",
    "images\\book.png",
    "/images/book.png",
    "https://example.com/book.png",
    "data:image/png;base64,abc",
    "images/./book.png",
    "images/"
  ];

  for (const image of invalid) {
    assert.equal(
      isLocalImage(image),
      false,
      `should reject ${image}`
    );
  }
});

test("D5: validateEntry accepts valid optional metadata", () => {
  const entry = {
    ...baseEntry,
    creator: "Example Author",
    year: 2026,
    added: "2026-12-18",
    archive: "https://archive.org/details/example",
    image: "https://example.com/cover.webp",
    alt: "Book cover",
    tags: ["programming", "computer science"]
  };

  assert.deepEqual(validateEntry(entry, "test"), []);
});

test("D6: validateEntry rejects invalid optional metadata", () => {
  const entry = {
    ...baseEntry,
    creator: "",
    year: {},
    added: "2026-02-30",
    archive: "javascript:alert(1)",
    image: "data:image/png;base64,abc",
    alt: "",
    tags: "programming"
  };

  const errors = validateEntry(entry, "test");

  for (const field of [
    "creator",
    "year",
    "added",
    "archive",
    "image",
    "alt",
    "tags"
  ]) {
    assert.ok(
      errors.some(message => message.includes(`"${field}"`)),
      `should report invalid "${field}"`
    );
  }
});

test("D7: validateEntry rejects an unsafe local image path", () => {
  const entry = {
    ...baseEntry,
    image: "images/../secret.png",
    alt: "An image"
  };

  const errors = validateEntry(entry, "test");

  assert.ok(
    errors.some(message => message.includes('"image"')),
    "should reject directory traversal"
  );
});
