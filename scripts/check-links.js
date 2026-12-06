"use strict";

const { loadCatalog } = require("../src/data.js");

const TIMEOUT = 15000;
const CONCURRENCY = 4;

const sleep = milliseconds =>
  new Promise(resolve => setTimeout(resolve, milliseconds));

async function request(url, method) {
  const response = await fetch(url, {
    method,
    redirect: "follow",
    signal: AbortSignal.timeout(TIMEOUT),
    headers: {
      "user-agent": "BookmaxxingLinkChecker/2.0",
      "accept": "*/*"
    }
  });

  const result = {
    status: response.status,
    destination: response.url
  };

  // Do not download entire books, videos, or PDF bodies.
  if (response.body) {
    await response.body.cancel().catch(() => {});
  }

  return result;
}

async function inspect(url) {
  let lastError;

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      let result;

      try {
        result = await request(url, "HEAD");
      } catch {
        result = await request(url, "GET");
      }

      if (result.status >= 400) {
        result = await request(url, "GET");
      }

      if (result.status >= 200 && result.status < 400) {
        return { kind: "ok", ...result };
      }

      if ([404, 410].includes(result.status)) {
        return { kind: "broken", ...result };
      }

      if (result.status === 429 || result.status >= 500) {
        if (attempt === 0) {
          await sleep(1500);
          continue;
        }
      }

      return { kind: "warning", ...result };
    } catch (error) {
      lastError = error.cause?.code || error.name;

      if (attempt === 0) await sleep(1000);
    }
  }

  return {
    kind: "warning",
    status: lastError || "Network error"
  };
}

async function main() {
  const catalog = loadCatalog();
  const urls = new Map();

  for (const entry of catalog.entries) {
    const links = [
      ["resource", entry.url],
      ["archive", entry.archive],
      ["image", entry.image]
    ];

    for (const [kind, value] of links) {
      if (!value || !/^https?:\/\//u.test(value)) continue;

      const normalized = new URL(value);

      // Fragments are not sent in HTTP requests.
      normalized.hash = "";

      const key = normalized.href;

      if (!urls.has(key)) {
        urls.set(key, []);
      }

      urls.get(key).push(
        `${entry.subject}: ${entry.title} (${kind})`
      );
    }
  }

  const jobs = [...urls.entries()];
  const results = [];

  let next = 0;

  async function worker() {
    while (next < jobs.length) {
      const [url, references] = jobs[next++];
      const result = await inspect(url);

      results.push({ url, references, ...result });
    }
  }

  await Promise.all(
    Array.from(
      { length: Math.min(CONCURRENCY, jobs.length) },
      worker
    )
  );

  for (const kind of ["broken", "warning"]) {
    const matching = results
      .filter(result => result.kind === kind)
      .sort((a, b) => a.url.localeCompare(b.url));

    if (!matching.length) continue;

    console.log(
      `\n${kind === "broken" ? "Missing pages" : "Check manually"}:`
    );

    for (const result of matching) {
      console.log(`\n${result.status} ${result.url}`);

      for (const reference of result.references) {
        console.log(`  ${reference}`);
      }
    }
  }

  const broken = results.filter(
    result => result.kind === "broken"
  ).length;

  const warnings = results.filter(
    result => result.kind === "warning"
  ).length;

  console.log(
    `\nChecked ${jobs.length} unique URLs: ` +
    `${broken} missing, ${warnings} inconclusive.`
  );

  console.log(
    "HTTP checks do not verify titles, content accuracy, " +
    "paywalls, or in-page anchors."
  );

  if (broken) process.exitCode = 1;
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});