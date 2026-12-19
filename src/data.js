"use strict";

const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const DATA_DIR = path.join(ROOT, "data");

const SECTION_LABELS = {
  books: "Books",
  reading: "Reading and reference",
  papers: "Research papers",
  watch: "Watch and listen"
};

const GROUP_ORDER = [
  "natural-sciences",
  "technology",
  "humanities",
  "arts",
  "society-and-mind",
  "life",
  "general"
];

const FORMAT_LABELS = {
  books: "Books and literature",
  articles: "Articles and essays",
  blogs: "Blogs and newsletters",
  papers: "Research papers",
  watch: "Watch and listen",
  courses: "Courses",
  archives: "Archives and collections",
  practice: "Practice and tools",
  reference: "Guides and reference",
  other: "Other resources"
};

const FORMAT_TYPES = {
  books: [
    "book",
    "book-series",
    "textbook",
    "story",
    "poem"
  ],
  articles: [
    "essay",
    "article",
    "letter",
    "report",
    "post",
    "thread"
  ],
  blogs: [
    "blog",
    "newsletter",
    "magazine"
  ],
  papers: [
    "paper"
  ],
  watch: [
    "video",
    "video-series",
    "film",
    "documentary",
    "lecture",
    "podcast",
    "audio"
  ],
  courses: [
    "course"
  ],
  archives: [
    "archive",
    "collection",
    "library",
    "database",
    "directory",
    "encyclopedia",
    "site",
    "topic"
  ],
  practice: [
    "exercise",
    "interactive",
    "tool",
    "toolkit",
    "design-system"
  ],
  reference: [
    "guide",
    "reference",
    "tutorial",
    "chapter",
    "manual",
    "handbook",
    "guidelines"
  ]
};

// Unicode normalization for text matching: decompose + remove diacritics + lowercase + collapse spaces
function normalize(value) {
  if (typeof value !== "string") return "";
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/gu, "")
    .toLowerCase()
    .replace(/\s+/gu, " ")
    .trim();
}

function isObject(value) {
  return value !== null &&
    typeof value === "object" &&
    !Array.isArray(value);
}

function isText(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function isHttpUrl(value) {
  if (!isText(value) || /[\s\u0000-\u001f]/u.test(value)) {
    return false;
  }

  try {
    const url = new URL(value);

    return ["http:", "https:"].includes(url.protocol) &&
      Boolean(url.hostname) &&
      !url.username &&
      !url.password;
  } catch {
    return false;
  }
}

function isDate(value) {
  if (typeof value !== "string" ||
      !/^\d{4}-\d{2}-\d{2}$/u.test(value)) {
    return false;
  }

  const date = new Date(`${value}T00:00:00Z`);

  return !Number.isNaN(date.getTime()) &&
    date.toISOString().slice(0, 10) === value;
}

function isLocalImage(value) {
  if (!isText(value)) return false;

  const parts = value.split("/");

  return parts[0] === "images" &&
    parts.length > 1 &&
    parts.slice(1).every(part =>
      /^[a-zA-Z0-9_.-]+$/u.test(part) &&
      part !== "." &&
      part !== ".."
    );
}

function titleFromSlug(slug) {
  return slug
    .split("-")
    .map(word => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (error) {
    throw new Error(
      `${path.relative(ROOT, file)}: ${error.message}`
    );
  }
}

function walkJson(directory) {
  return fs.readdirSync(directory, { withFileTypes: true })
    .sort((a, b) => a.name.localeCompare(b.name, "en"))
    .flatMap(item => {
      const file = path.join(directory, item.name);

      if (item.isDirectory()) return walkJson(file);

      return item.isFile() && item.name.endsWith(".json")
        ? [file]
        : [];
    });
}

function formatFor(entry) {
  for (const [format, types] of Object.entries(FORMAT_TYPES)) {
    if (types.includes(entry.type)) return format;
  }

  if (entry.section === "books") return "books";
  if (entry.section === "papers") return "papers";
  if (entry.section === "watch") return "watch";

  return "other";
}

function validateEntry(entry, location) {
  const errors = [];

  if (!isObject(entry)) {
    return [`${location}: entry must be an object`];
  }

  for (const key of ["section", "type", "title", "url", "why"]) {
    if (!isText(entry[key])) {
      errors.push(`${location}: "${key}" must be a nonempty string`);
    }
  }

  if (isText(entry.section) &&
      !Object.hasOwn(SECTION_LABELS, entry.section)) {
    errors.push(`${location}: unknown section "${entry.section}"`);
  }

  if (isText(entry.type) &&
      !/^[a-z][a-z0-9-]*$/u.test(entry.type)) {
    errors.push(`${location}: "type" must be a lowercase slug`);
  }

  if (!isHttpUrl(entry.url)) {
    errors.push(`${location}: "url" must be a valid HTTP(S) URL`);
  }

  if (entry.archive !== undefined && !isHttpUrl(entry.archive)) {
    errors.push(`${location}: "archive" must be a valid HTTP(S) URL`);
  }

  if (entry.creator !== undefined && !isText(entry.creator)) {
    errors.push(`${location}: "creator" must be a nonempty string`);
  }

  if (entry.year !== undefined &&
      !Number.isInteger(entry.year) &&
      !isText(entry.year)) {
    errors.push(`${location}: "year" must be an integer or text`);
  }

  if (entry.added !== undefined && !isDate(entry.added)) {
    errors.push(`${location}: "added" must be a real YYYY-MM-DD date`);
  }

  if (entry.image !== undefined) {
    if (!isHttpUrl(entry.image) && !isLocalImage(entry.image)) {
      errors.push(
        `${location}: "image" must be an HTTP(S) URL or images/file.ext`
      );
    }

    if (!isText(entry.alt)) {
      errors.push(`${location}: images require descriptive "alt" text`);
    }

    if (isLocalImage(entry.image)) {
      const imageFile = path.join(ROOT, ...entry.image.split("/"));

      if (!fs.existsSync(imageFile) ||
          !fs.statSync(imageFile).isFile()) {
        errors.push(`${location}: missing image "${entry.image}"`);
      }
    }
  }

  if (entry.tags !== undefined &&
      (!Array.isArray(entry.tags) || !entry.tags.every(isText))) {
    errors.push(`${location}: "tags" must be an array of strings`);
  }

  return errors;
}

function loadCatalog() {
  if (!fs.existsSync(DATA_DIR)) {
    throw new Error("Missing data/ directory.");
  }

  const errors = [];
  const subjects = [];
  const subjectIds = new Set();

  const reservedIds = new Set([
    "index",
    "style",
    "search",
    "feed",
    "sitemap",
    "robots",
    "top",
    "main",
    "contents",
    "catalog",
    "about",
    "recent",
    "filters",
    "q",
    "subject",
    "format",
    "count",
    "empty",
    "clear",
    "catalog-title"
  ]);

  const groupMetadata = new Map();

  for (const file of walkJson(DATA_DIR)) {
    const relative = path.relative(DATA_DIR, file);
    const parts = relative.split(path.sep);
    const name = path.basename(file);
    const group = parts.length > 1 ? parts[0] : "general";

    let data;

    try {
      data = readJson(file);
    } catch (error) {
      errors.push(error.message);
      continue;
    }

    if (name === "_group.json") {
      // Only top-level group metadata controls the navigation.
      if (parts.length === 2 && isObject(data)) {
        groupMetadata.set(group, data);
      }
      continue;
    }

    // Other underscore-prefixed JSON files are reserved metadata.
    if (name.startsWith("_")) continue;

    const id = path.basename(name, ".json");
    const location = `data/${relative}`;

    if (!/^[a-z][a-z0-9-]*$/u.test(id) ||
        reservedIds.has(id) ||
        id.startsWith("entry-")) {
      errors.push(`${location}: invalid or reserved subject slug "${id}"`);
      continue;
    }

    if (subjectIds.has(id)) {
      errors.push(`${location}: duplicate subject slug "${id}"`);
      continue;
    }

    subjectIds.add(id);

    if (!isObject(data)) {
      errors.push(`${location}: subject must be an object`);
      continue;
    }

    if (!isText(data.title)) {
      errors.push(`${location}: missing subject title`);
    }

    if (!Array.isArray(data.entries)) {
      errors.push(`${location}: "entries" must be an array`);
    }

    const related = data.see === undefined ? [] : data.see;

    if (!Array.isArray(related) || !related.every(isText)) {
      errors.push(`${location}: "see" must be an array of subject slugs`);
    }

    const entries = Array.isArray(data.entries) ? data.entries : [];
    const urls = new Set();

    entries.forEach((entry, index) => {
      const at = `${location}, entry ${index + 1}`;

      errors.push(...validateEntry(entry, at));

      if (isObject(entry) && isHttpUrl(entry.url)) {
        const key = new URL(entry.url).href;

        if (urls.has(key)) {
          errors.push(`${at}: duplicate URL within this subject`);
        }

        urls.add(key);
      }
    });

    subjects.push({
      id,
      group,
      file,
      title: isText(data.title) ? data.title.trim() : id,
      see: Array.isArray(related) ? related.filter(isText) : [],
      entries
    });
  }

  const byId = new Map(subjects.map(subject => [subject.id, subject]));

  for (const subject of subjects) {
    for (const id of subject.see) {
      if (!byId.has(id)) {
        errors.push(`${subject.id}: unknown related subject "${id}"`);
      }
    }
  }

  if (!subjects.length) {
    errors.push("No subject files found in data/.");
  }

  if (errors.length) {
    throw new Error(`Catalog validation failed:\n\n${errors.join("\n")}`);
  }

  const groups = [...new Set(subjects.map(subject => subject.group))]
    .map(id => {
      const metadata = groupMetadata.get(id) || {};
      const defaultOrder = GROUP_ORDER.indexOf(id);

      return {
        id,
        title: isText(metadata.title)
          ? metadata.title.trim()
          : titleFromSlug(id),
        order: Number.isFinite(metadata.order)
          ? metadata.order
          : defaultOrder >= 0 ? defaultOrder : 999
      };
    })
    .sort((a, b) =>
      a.order - b.order || a.title.localeCompare(b.title, "en")
    );

  const groupRanks = new Map(
    groups.map((group, index) => [group.id, index])
  );

  subjects.sort((a, b) =>
    groupRanks.get(a.group) - groupRanks.get(b.group) ||
    a.title.localeCompare(b.title, "en")
  );

  const entries = subjects.flatMap(subject =>
    subject.entries.map((entry, index) => ({
      ...entry,
      subject: subject.id,
      subjectTitle: subject.title,
      format: formatFor(entry),
      anchor: `entry-${subject.id}-${index + 1}`
    }))
  );

  return { groups, subjects, entries, byId };
}

module.exports = {
  ROOT,
  SECTION_LABELS,
  FORMAT_LABELS,
  isObject,
  isText,
  isHttpUrl,
  isDate,
  isLocalImage,
  readJson,
  validateEntry,
  loadCatalog
};