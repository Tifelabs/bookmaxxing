
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const ROOT = process.cwd();
const DATA_DIR = path.join(ROOT, 'data');

const FIX = process.argv.includes('--fix');
const HELP = process.argv.includes('--help');

function usage() {
  console.log(`
Bookmaxxing Catalog Deduplicator

Usage:
  node scripts/dedupe.js          Scan for duplicate URLs
  node scripts/dedupe.js --fix    Remove duplicate URLs
  node scripts/dedupe.js --help   Show this help

Options:
  --fix    Remove later occurrences, keeping the first.
  --help   Display usage information.
`);
}

function getFiles(dir) {
  if (!fs.existsSync(dir)) {
    throw new Error(`Directory not found: ${dir}`);
  }

  return fs.readdirSync(dir, { withFileTypes: true })
    .flatMap(item => {
      const fullPath = path.join(dir, item.name);

      if (item.isDirectory()) {
        return getFiles(fullPath);
      }

      return item.isFile() && item.name.endsWith('.json')
        ? [fullPath]
        : [];
    });
}

function inspectFile(file) {
  const raw = fs.readFileSync(file, 'utf8');
  const data = JSON.parse(raw);

  // Only process catalog files.
  if (!Array.isArray(data.entries)) return null;

  const seen = new Map();
  const duplicates = [];

  data.entries.forEach((entry, index) => {
    if (typeof entry.url !== 'string' || !entry.url) return;

    // Exact URL matching, consistent with catalog validation.
    const url = entry.url;

    if (seen.has(url)) {
      const original = seen.get(url);

      duplicates.push({
        index,
        originalIndex: original.index,
        title: entry.title || '(untitled)',
        originalTitle: original.entry.title || '(untitled)',
        url
      });
    } else {
      seen.set(url, { index, entry });
    }
  });

  return { file, data, duplicates };
}

function report(results) {
  let total = 0;

  for (const result of results) {
    if (!result || !result.duplicates.length) continue;

    console.log(`\n${path.relative(ROOT, result.file)}`);
    console.log('-'.repeat(60));

    for (const duplicate of result.duplicates) {
      console.log(
        `Duplicate entry ${duplicate.index + 1}: ${duplicate.title}`
      );

      console.log(
        `  Original entry: ${duplicate.originalIndex + 1} (${duplicate.originalTitle})`
      );

      console.log(`  URL: ${duplicate.url}`);
      console.log();
    }

    total += result.duplicates.length;
  }

  console.log('\n' + '='.repeat(60));
  console.log(`Files scanned: ${results.filter(Boolean).length}`);
  console.log(`Duplicate URLs: ${total}`);

  if (total && !FIX) {
    console.log('\nRun with --fix to remove later occurrences.');
  }

  if (!total) {
    console.log('\nCatalog is clean. No duplicate URLs found.');
  }

  return total;
}

function fixDuplicates(results) {
  const affected = results.filter(
    result => result && result.duplicates.length
  );

  if (!affected.length) return;

  // Create backups outside the repository.
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupDir = path.join(
    os.tmpdir(),
    `bookmaxxing-dedupe-${timestamp}`
  );

  // Back up every affected file before modifying anything.
  for (const result of affected) {
    const relative = path.relative(DATA_DIR, result.file);
    const backupPath = path.join(backupDir, relative);

    fs.mkdirSync(path.dirname(backupPath), { recursive: true });
    fs.copyFileSync(result.file, backupPath);
  }

  for (const result of affected) {
    const indexes = new Set(
      result.duplicates.map(duplicate => duplicate.index)
    );

    result.data.entries = result.data.entries.filter(
      (_, index) => !indexes.has(index)
    );

    fs.writeFileSync(
      result.file,
      JSON.stringify(result.data, null, 2) + '\n'
    );

    console.log(
      `Fixed ${path.relative(ROOT, result.file)}: removed ${indexes.size}`
    );
  }

  console.log(`\nBackups saved to: ${backupDir}`);
}

function main() {
  if (HELP) {
    usage();
    return;
  }

  try {
    const files = getFiles(DATA_DIR);

    // Parse and inspect every file before making changes.
    const results = files.map(inspectFile);

    const total = report(results);

    if (FIX && total) {
      console.log('\nApplying duplicate cleanup...\n');
      fixDuplicates(results);
      console.log('\nCleanup complete.');
    }
  } catch (error) {
    console.error('\nCatalog dedupe failed:');
    console.error(error.message);
    process.exitCode = 1;
  }
}

main();
