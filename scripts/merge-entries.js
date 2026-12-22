
"use strict";

const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const dataDir = path.join(root, "data");

const args = process.argv.slice(2);
const dedupe = args.includes("--dedupe");
const input = args.find(arg => !arg.startsWith("--"));

function getDataFiles() {
  const files = {};

  for (const group of fs.readdirSync(dataDir)) {
    const groupDir = path.join(dataDir, group);

    if (!fs.statSync(groupDir).isDirectory()) continue;

    for (const file of fs.readdirSync(groupDir)) {
      if (!file.endsWith(".json") || file.startsWith("_")) continue;

      const id = file.slice(0, -5);
      files[id] = path.join(groupDir, file);
    }
  }

  return files;
}

function deduplicate() {
  let totalRemoved = 0;

  for (const [id, file] of Object.entries(getDataFiles())) {
    const data = JSON.parse(fs.readFileSync(file, "utf8"));
    const seen = new Set();
    const original = data.entries.length;

    data.entries = data.entries.filter(entry => {
      if (!entry.url) return true;

      if (seen.has(entry.url)) return false;

      seen.add(entry.url);
      return true;
    });

    const removed = original - data.entries.length;

    if (removed > 0) {
      fs.writeFileSync(file, JSON.stringify(data, null, 2) + "\n");
      console.log(`${id}: removed ${removed}, now ${data.entries.length}`);
      totalRemoved += removed;
    }
  }

  console.log(`\nDone. Removed ${totalRemoved} duplicate entries.`);
}

function mergeEntries() {
  if (!input) {
    console.error("Usage: node scripts/merge-entries.js <entries.json>");
    process.exit(1);
  }

  const additions = JSON.parse(fs.readFileSync(input, "utf8"));
  const files = getDataFiles();

  let totalAdded = 0;
  let totalSkipped = 0;

  for (const [id, entries] of Object.entries(additions)) {
    if (!files[id]) {
      console.error(`Skipping "${id}": no matching data file.`);
      continue;
    }

    const data = JSON.parse(fs.readFileSync(files[id], "utf8"));
    const seen = new Set(data.entries.map(entry => entry.url));

    let added = 0;
    let skipped = 0;

    for (const entry of entries) {
      if (seen.has(entry.url)) {
        skipped++;
        continue;
      }

      seen.add(entry.url);
      data.entries.push(entry);
      added++;
    }

    fs.writeFileSync(files[id], JSON.stringify(data, null, 2) + "\n");

    console.log(`${id}: +${added}, skipped ${skipped}, now ${data.entries.length}`);

    totalAdded += added;
    totalSkipped += skipped;
  }

  console.log(`Done. Added ${totalAdded}, skipped ${totalSkipped} duplicates.`);
}

if (dedupe) {
  deduplicate();
} else {
  mergeEntries();
}
