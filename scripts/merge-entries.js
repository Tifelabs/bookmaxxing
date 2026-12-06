// Adds entries from a JSON file to your data files, skipping URLs already present.
// Usage (from the project root): node scripts/merge-entries.js batch-2-entries.json
// The JSON file looks like { "astronomy": [ {entry}, ... ], "biology": [ ... ] }
const fs = require("fs");
const path = require("path");

const input = process.argv[2];

if (!input) {
  console.error("Usage: node scripts/merge-entries.js <entries.json>");
  process.exit(1);
}

const root = path.join(__dirname, "..");
const dataDir = path.join(root, "data");
const additions = JSON.parse(fs.readFileSync(input, "utf8"));

const files = {};

for (const group of fs.readdirSync(dataDir)) {
  const groupDir = path.join(dataDir, group);

  if (!fs.statSync(groupDir).isDirectory()) continue;

  for (const file of fs.readdirSync(groupDir)) {
    if (file.endsWith(".json") && !file.startsWith("_")) {
      files[file.replace(".json", "")] = path.join(groupDir, file);
    }
  }
}

let totalAdded = 0;
let totalSkipped = 0;

for (const [id, entries] of Object.entries(additions)) {
  if (!files[id]) {
    console.error(`Skipping "${id}": no data file with that id.`);
    continue;
  }

  const data = JSON.parse(fs.readFileSync(files[id], "utf8"));
  const seen = new Set(data.entries.map(entry => entry.url));
  let added = 0;
  let skipped = 0;

  for (const entry of entries) {
    if (seen.has(entry.url)) {
      skipped += 1;
      continue;
    }

    seen.add(entry.url);
    data.entries.push(entry);
    added += 1;
  }

  fs.writeFileSync(files[id], JSON.stringify(data, null, 2) + "\n");
  console.log(`${id}: +${added}, skipped ${skipped}, now ${data.entries.length}`);
  totalAdded += added;
  totalSkipped += skipped;
}

console.log(`Done. Added ${totalAdded}, skipped ${totalSkipped} duplicates.`);