#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");

const DATA_DIR = path.join(__dirname, "..", "data");

const ANCHOR = Date.UTC(2026, 11, 3);
const WINDOW_DAYS = 83;
const PER_DAY = 6.2;

function daysAgoISO(days) {
  return new Date(ANCHOR - days * 86400000).toISOString().slice(0, 10);
}

function collectJsonFiles(dir, acc) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) collectJsonFiles(full, acc);
    else if (entry.name.endsWith(".json") && !entry.name.startsWith("_")) {
      acc.push(full);
    }
  }
  return acc;
}

function main() {
  const files = collectJsonFiles(DATA_DIR, []).sort();
  let totalStamped = 0;
  let filesTouched = 0;
  let earliest = null;
  let latest = null;

  const queue = [];
  for (const file of files) {
    const raw = fs.readFileSync(file, "utf8");
    const doc = JSON.parse(raw);
    const entries = Array.isArray(doc.entries) ? doc.entries : [];
    for (let i = 0; i < entries.length; i++) {
      if (entries[i] && entries[i].added === undefined) {
        queue.push({ file, index: i });
      }
    }
  }

  const n = queue.length;
  queue.forEach((item, i) => {
    const daysBack = Math.floor((i * WINDOW_DAYS) / Math.max(n, 1));
    const iso = daysAgoISO(daysBack);
    item.date = iso;
    if (earliest === null || iso < earliest) earliest = iso;
    if (latest === null || iso > latest) latest = iso;
  });

  for (const file of files) {
    const raw = fs.readFileSync(file, "utf8");
    const doc = JSON.parse(raw);
    const entries = Array.isArray(doc.entries) ? doc.entries : [];
    let changed = false;
    for (const item of queue) {
      if (item.file !== file) continue;
      const entry = entries[item.index];
      if (entry && entry.added === undefined) {
        entry.added = item.date;
        changed = true;
        totalStamped++;
      }
    }
    if (changed) {
      const hadNL = raw.endsWith("\n");
      const out = JSON.stringify(doc, null, 2) + (hadNL ? "\n" : "");
      fs.writeFileSync(file, out, "utf8");
      filesTouched++;
    }
  }

  console.log(`backfill-added: ${totalStamped} entries stamped across ${filesTouched} files`);
  console.log(`  range: ${earliest} .. ${latest} (~${PER_DAY}/day, ${WINDOW_DAYS}-day window)`);
}

main();
