"use strict";
require("dotenv").config();

const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const {
  ROOT,
  SECTION_LABELS,
  FORMAT_LABELS,
  isObject,
  isText,
  isHttpUrl,
  readJson,
  loadCatalog
} = require("./data.js");

const OUTPUT = path.join(ROOT, "dist");

function escape(value) {
  return String(value ?? "").replace(/[&<>"']/gu, character => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[character]);
}

function xml(value) {
  return escape(String(value ?? "").replace(
    /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/gu,
    ""
  ));
}

function readSite() {
  const site = readJson(path.join(ROOT, "config", "site.json"));

  if (!isObject(site)) {
    throw new Error("config/site.json must contain an object.");
  }

  for (const field of ["title", "tagline", "description"]) {
    if (!isText(site[field])) {
      throw new Error(`config/site.json: missing "${field}"`);
    }
  }

  if (!isHttpUrl(site.url)) {
    throw new Error("config/site.json: invalid site URL");
  }

  const base = new URL(site.url);

  if (base.search || base.hash) {
    throw new Error("Site URL must not contain a query or fragment.");
  }

  if (!base.pathname.endsWith("/")) base.pathname += "/";

  for (const field of ["github", "support", "kofi"]) {
    if (site[field] && !isHttpUrl(site[field])) {
      throw new Error(`config/site.json: invalid "${field}" URL`);
    }
  }

  const github = site.github
    ? site.github.replace(/\/+$/u, "")
    : "";

  const donate = isObject(site.donate) ? site.donate : {};
  const evmAddress = /^0x[0-9a-fA-F]{40}$/u;

  const EVM_NETWORKS = new Set([
    "ethereum",
    "base",
    "arbitrum",
    "optimism",
    "polygon"
  ]);

  const BASE58 =
    "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

  const isSolanaAddress = value => {
    if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/u.test(value)) return false;

    let number = 0n;

    for (const character of value) {
      number = number * 58n + BigInt(BASE58.indexOf(character));
    }

    const hex = number.toString(16);
    const bytes = Math.ceil(hex.length / 2);
    const leadingZeros = value.match(/^1*/u)[0].length;

    return bytes + leadingZeros === 32;
  };

  const network = String(donate.usdcNetwork || "Ethereum").trim();
  const networkKey = network.toLowerCase();
  const isSolana = networkKey === "solana";

  if (!isSolana && !EVM_NETWORKS.has(networkKey)) {
    throw new Error(
      `config/site.json: donate.usdcNetwork "${network}" is not supported. ` +
      "Use Solana, Ethereum, Base, Arbitrum, Optimism, or Polygon."
    );
  }

  if (donate.ethAddress && !evmAddress.test(donate.ethAddress)) {
    throw new Error(
      "config/site.json: donate.ethAddress is not a valid Ethereum " +
      "address (0x followed by 40 hexadecimal characters)."
    );
  }

  if (donate.usdcAddress) {
    const valid = isSolana
      ? isSolanaAddress(donate.usdcAddress)
      : evmAddress.test(donate.usdcAddress);

    if (!valid) {
      throw new Error(
        isSolana
          ? "config/site.json: donate.usdcAddress is not a valid Solana " +
            "address (32 bytes, base58, usually 43 or 44 characters)."
          : "config/site.json: donate.usdcAddress is not a valid " +
            "Ethereum-style address (0x followed by 40 hexadecimal characters)."
      );
    }
  }

  const rawVerses = Array.isArray(site.verses)
    ? site.verses
    : isObject(site.verse)
      ? [site.verse]
      : [];

  const verses = rawVerses.map((item, index) => {
    if (!isObject(item) || !item.text || !item.reference) {
      throw new Error(
        `config/site.json: verses[${index}] needs both "text" and "reference".`
      );
    }

    return {
      text: String(item.text),
      reference: String(item.reference),
      version: String(item.version || "KJV")
    };
  });

  const seconds = Number(site.verseIntervalSeconds ?? 8);

  if (!Number.isFinite(seconds) || seconds < 4 || seconds > 60) {
    throw new Error(
      'config/site.json: "verseIntervalSeconds" must be between 4 and 60.'
    );
  }

  const email = String(site.email || "").trim();

  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(email)) {
    throw new Error('config/site.json: "email" is not a valid email address.');
  }

  const badgeFlags = isObject(site.badges) ? site.badges : {};
  const author = isObject(site.author) ? site.author : {};

  if (author.url && !isHttpUrl(author.url)) {
    throw new Error('config/site.json: invalid "author.url"');
  }

  const eth = donate.ethAddress || "";

  return {
    ...site,
    base: base.href,
    submit: github ? `${github}/issues/new` : "",
    source: github,
    email,
    badges: {
      new: badgeFlags.new !== false,
      canada: badgeFlags.canada !== false,
      mail: badgeFlags.mail !== false,
      rss: badgeFlags.rss !== false
    },
    support: site.support || site.kofi || "",
    verses,
    verseInterval: seconds * 1000,
    eth,
    usdc: donate.usdcAddress || (isSolana ? "" : eth),
    usdcNetwork: isSolana
      ? "Solana"
      : network.charAt(0).toUpperCase() + network.slice(1).toLowerCase(),
    author: {
      name: author.name || site.title,
      url: author.url || ""
    }
  };
}

// Animated badges. People who prefer reduced motion get a still image.
function renderBadge(name, alt, width, height) {
  return `<picture class="badge"><source srcset="images/badges/${name}-static.png" media="(prefers-reduced-motion: reduce)"><img src="images/badges/${name}.gif" alt="${escape(alt)}" width="${width}" height="${height}"></picture>`;
}

function renderRssIcon(enabled) {
  return enabled
    ? '<img class="rss-icon" src="images/badges/rss.svg" alt="" width="16" height="16"> '
    : "";
}

function renderVerse(site) {
  const verses = site.verses;

  if (!verses.length) return "";

  const link = verse =>
    "https://www.biblegateway.com/passage/?search=" +
    `${encodeURIComponent(verse.reference)}&version=${encodeURIComponent(verse.version)}`;

  const slides = verses.map((verse, index) => `
        <figure class="verse-slide${index === 0 ? " is-active" : ""}">
          <blockquote>
            <p>${escape(verse.text)}</p>
          </blockquote>
          <figcaption>
            <a href="${escape(link(verse))}" rel="noopener">${escape(verse.reference)}</a>
            (${escape(verse.version)})
          </figcaption>
        </figure>`).join("");

  const controls = verses.length > 1 ? `
      <div class="verse-controls" hidden>
        ${verses.map((verse, index) => `<button class="verse-dot" type="button" aria-label="Show ${escape(verse.reference)}"${index === 0 ? ' aria-current="true"' : ""}></button>`).join("\n        ")}
        <button class="verse-pause" type="button">Pause</button>
      </div>` : "";

  return `
      <div class="verse" id="verses" role="group" aria-label="Verses" data-interval="${site.verseInterval}">
        <div class="verse-stage">${slides}
        </div>${controls}
      </div>`;
}

function renderDonate(site) {
  const pills = [];
  const wallets = [];

  if (site.kofi) {
    pills.push(
      `<a class="donate-button donate-button--large" href="${escape(site.kofi)}" rel="noopener">☕ Ko-fi</a>`
    );
  }

  if (site.eth) {
    pills.push(
      `<a class="donate-button donate-button--large" href="#wallet-eth" data-copy="${escape(site.eth)}" aria-label="Copy ETH address">Ξ ETH</a>`
    );
    wallets.push(`
        <div class="wallet" id="wallet-eth">
          <dt>ETH <span class="muted">on Ethereum</span></dt>
          <dd><code>${escape(site.eth)}</code></dd>
        </div>`);
  }

  if (site.usdc) {
    pills.push(
      `<a class="donate-button donate-button--large" href="#wallet-usdc" data-copy="${escape(site.usdc)}" aria-label="Copy USDC address on ${escape(site.usdcNetwork)}">$ USDC on ${escape(site.usdcNetwork)}</a>`
    );
    wallets.push(`
        <div class="wallet" id="wallet-usdc">
          <dt>USDC <span class="muted">on ${escape(site.usdcNetwork)}</span></dt>
          <dd><code>${escape(site.usdc)}</code></dd>
        </div>`);
  }

  if (!pills.length) return "";

  return `
    <section id="support" class="support" aria-labelledby="support-title">
      <h2 id="support-title">Support ${escape(site.title)}</h2>

      <p>
        ${escape(site.title)} has no ads, accounts, or tracking.
        If it has been useful to you, you can help keep it going.
      </p>

      <div class="pill-row">
        ${pills.join("\n        ")}
      </div>

      ${wallets.length ? `
      <dl class="wallets">${wallets.join("")}
      </dl>

      <p class="meta">
        Crypto gifts are final. Send only on the network shown${
          site.usdc && site.usdcNetwork === "Solana"
            ? " (when sending USDC from an exchange, choose Solana as the network)"
            : ""
        }, and check the address before you send.
      </p>` : ""}

      <p id="copy-status" class="visually-hidden" role="status" aria-live="polite"></p>
    </section>`;
}

function isValidDate(date) {
  if (
    typeof date !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/u.test(date)
  ) {
    return false;
  }

  const parsed = new Date(`${date}T00:00:00Z`);

  return (
    Number.isFinite(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === date
  );
}

function isWithinDays(date, days) {
  if (!isValidDate(date) || !Number.isInteger(days) || days < 1) {
    return false;
  }

  const today = new Date().toISOString().slice(0, 10);
  const cutoff = new Date(`${today}T00:00:00Z`);

  cutoff.setUTCDate(cutoff.getUTCDate() - days);

  return (
    date >= cutoff.toISOString().slice(0, 10) &&
    date <= today
  );
}

// NEW badge remains visible for seven days after publication.
function isNewEntry(entry) {
  return Boolean(entry.added && isWithinDays(entry.added, 7));
}

function renderEntry(entry, newBadge = "") {
  const metadata = [
    entry.creator,
    entry.year,
    entry.type.replace(/-/gu, " ")
  ].filter(value => value !== undefined && value !== "");

  const archive = entry.archive
    ? `<a class="archive-link" href="${escape(entry.archive)}">Archived copy</a>`
    : "";

  const image = entry.image
    ? `
      <img
        class="resource-image"
        src="${escape(entry.image)}"
        alt="${escape(entry.alt)}"
        loading="lazy"
        decoding="async"
      >`
    : "";

  const tags = entry.tags?.length
    ? `<p class="tags">${entry.tags.map(escape).join(" · ")}</p>`
    : "";

  return `
    <li
      id="${escape(entry.anchor)}"
      class="resource"
      data-format="${escape(entry.format)}"
    >
      <a class="resource-title" href="${escape(entry.url)}">${escape(entry.title)}${newBadge ? ` ${newBadge}` : ""}</a>
      <p class="resource-meta">${metadata.map(escape).join(" · ")}</p>
      <p class="resource-why">${escape(entry.why)}</p>
      ${tags}
      ${archive}
      ${image}
    </li>`;
}

function recentEntries(entries) {
  const today = new Date().toISOString().slice(0, 10);
  const seen = new Set();

  return entries
    .filter(entry => entry.added && entry.added <= today)
    .sort((a, b) =>
      b.added.localeCompare(a.added) ||
      a.title.localeCompare(b.title, "en")
    )
    .filter(entry => {
      const key = new URL(entry.url).href;

      if (seen.has(key)) return false;

      seen.add(key);
      return true;
    });
}

function renderFeed(site, entries) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>${xml(site.title)}: recently added</title>
    <link>${xml(site.base)}</link>
    <description>${xml(site.description)}</description>
    <language>en</language>
    ${entries.slice(0, 30).map(entry => {
      const guid = crypto
        .createHash("sha256")
        .update(new URL(entry.url).href)
        .digest("hex");

      const date = new Date(
        `${entry.added}T00:00:00Z`
      ).toUTCString();

      return `
      <item>
        <title>${xml(entry.title)}</title>
        <link>${xml(entry.url)}</link>
        <guid isPermaLink="false">urn:sha256:${guid}</guid>
        <pubDate>${xml(date)}</pubDate>
        <description>${xml(`${entry.why} — ${entry.subjectTitle}`)}</description>
      </item>`;
    }).join("\n")}
  </channel>
</rss>
`;
}

const pageUrl = id => `${id}.html`;

function renderContents(catalog) {
  return catalog.groups.map(group => {
    const subjects = catalog.subjects.filter(
      subject => subject.group === group.id
    );

    return `
      <div class="collection-group">
        <h3>${escape(group.title)}</h3>
        <ul>
          ${subjects.map(subject => `
            <li>
              <a href="${pageUrl(subject.id)}">${escape(subject.title)}</a>
              <span class="nav-count">${subject.entries.length}</span>
            </li>`).join("\n")}
        </ul>
      </div>`;
  }).join("\n");
}

function renderRecent(recent, rssIcon = "", newBadge = "") {
  if (!recent.length) return "";

  return `
    <section id="recent" class="recent-section" aria-labelledby="recent-title">
      <div class="section-heading">
        <h2 id="recent-title">Recently added</h2>
        <a href="feed.xml">${rssIcon}RSS feed</a>
      </div>
      <ul class="recent-list">
        ${recent.slice(0, 8).map(entry => `
          <li>
            <a href="${pageUrl(entry.subject)}#${escape(entry.anchor)}">${escape(entry.title)}${isNewEntry(entry) && newBadge ? ` ${newBadge}` : ""}</a>
            <span class="muted">${escape(entry.subjectTitle)}</span>
          </li>`).join("\n")}
      </ul>
    </section>`;
}

function renderSubjectBody(subject, entries, catalog, index, newBadge = "") {
  const sections = Object.entries(SECTION_LABELS)
    .map(([key, label]) => {
      const matching = entries.filter(entry => entry.section === key);

      if (!matching.length) return "";

      return `
        <section class="resource-group" aria-labelledby="group-${key}">
          <h2 id="group-${key}">${escape(label)}</h2>
          <ul class="resource-list">
            ${matching.map(entry =>
              renderEntry(entry, isNewEntry(entry) ? newBadge : "")
            ).join("\n")}
          </ul>
        </section>`;
    })
    .join("\n");

  const jump = Object.entries(SECTION_LABELS)
    .filter(([key]) => entries.some(entry => entry.section === key))
    .map(([key, label]) => `<a href="#group-${key}">${escape(label)}</a>`)
    .join(" · ");

  const related = subject.see.length
    ? `<p class="see">Related: ${subject.see.map(id =>
        `<a href="${pageUrl(id)}">${escape(catalog.byId.get(id).title)}</a>`
      ).join(" · ")}</p>`
    : "";

  const previous = catalog.subjects[index - 1];
  const next = catalog.subjects[index + 1];

  const neighbours = `
    <nav class="subject-nav" aria-label="More subjects">
      ${previous
        ? `<a rel="prev" href="${pageUrl(previous.id)}">← ${escape(previous.title)}</a>`
        : "<span></span>"}
      <a href="index.html#contents">All subjects</a>
      ${next
        ? `<a rel="next" href="${pageUrl(next.id)}">${escape(next.title)} →</a>`
        : "<span></span>"}
    </nav>`;

  return { sections, jump, related, neighbours };
}

// Either location works. The first one that exists is used.
const X_FILE_CANDIDATES = [
  path.join(ROOT, "collections", "x-bangers.json"),
  path.join(ROOT, "data", "_x-bangers.json")
];

function loadXCollection() {
  const file = X_FILE_CANDIDATES.find(candidate => fs.existsSync(candidate));

  if (!file) {
    console.warn(
      "Best of X: no collection file found, so the section is skipped. " +
      "Looked for: " +
      X_FILE_CANDIDATES.map(candidate => path.relative(ROOT, candidate)).join(", ")
    );
    return null;
  }

  const label = path.relative(ROOT, file);

  let raw;

  try {
    raw = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (error) {
    throw new Error(`${label} is not valid JSON: ${error.message}`);
  }

  if (!isObject(raw)) {
    throw new Error(`${label}: collection must contain a JSON object.`);
  }

  if (raw.entries !== undefined && !Array.isArray(raw.entries)) {
    throw new Error(`${label}: "entries" must be an array.`);
  }

  const hosts = new Set([
    "x.com",
    "www.x.com",
    "twitter.com",
    "www.twitter.com",
    "mobile.twitter.com"
  ]);

  const errors = [];
  const seen = new Set();
  const entries = [];
  const drafts = [];

  (Array.isArray(raw.entries) ? raw.entries : []).forEach((item, index) => {
    const at = `${label}, entry ${index + 1}`;

    if (!isObject(item)) {
      errors.push(`${at}: must be an object`);
      return;
    }

    const author = String(item.author || "").trim();
    const title = String(item.title || "").trim();
    const link = String(item.url || item.link || "").trim();
    const kind = item.kind || "article";

    if (!author) errors.push(`${at}: missing "author"`);
    if (!title && kind === "article") {
      errors.push(`${at}: missing "title"`);
    }

    let url = "";
    let handle = "";

       try {
      if (!isHttpUrl(link)) {
        throw new Error("invalid HTTP(S) URL");
      }

      const parsed = new URL(link);

      if (hosts.has(parsed.hostname.toLowerCase())) {
        const match = parsed.pathname.match(
          /^\/([A-Za-z0-9_]{1,15})\/status\/(\d+)\/?$/u
        );

        if (!match) throw new Error("invalid X post URL");

        handle = match[1];
        url = `https://x.com/${match[1]}/status/${match[2]}`;
      } else {
        url = parsed.href;
      }
    } catch {
      errors.push(
        `${at}: "url" must be a valid HTTP(S) article or X post URL`
      );
    }

    let profile = String(item.profile || "").trim();

    if (profile) {
      try {
        const parsed = new URL(profile);
        const profileHosts = new Set([
          "x.com",
          "www.x.com",
          "twitter.com",
          "www.twitter.com",
          "mobile.twitter.com"
        ]);

        if (
          !["https:", "http:"].includes(parsed.protocol) ||
          !profileHosts.has(parsed.hostname.toLowerCase()) ||
          !/^\/[A-Za-z0-9_]{1,15}\/?$/u.test(parsed.pathname) ||
          parsed.username ||
          parsed.password
        ) {
          throw new Error("invalid profile");
        }

        profile = `https://x.com/${parsed.pathname.split("/").filter(Boolean)[0]}`;
      } catch {
        errors.push(`${at}: "profile" must link to an X profile`);
        profile = "";
      }
    }

    if (!["article", "screenshot"].includes(kind)) {
      errors.push(`${at}: "kind" must be "article" or "screenshot"`);
    }

    let image = "";

    if (kind === "screenshot") {
      image = String(item.image || "").trim();

      const local = /^images\/x\/[\w.-]+$/u.test(image);

      if (!local && !isHttpUrl(image)) {
        errors.push(
          `${at}: screenshots need an "image" like images/x/name.png`
        );
        } else if (local) {
        const imageFile = path.join(ROOT, image);

        if (
          !fs.existsSync(imageFile) ||
          !fs.statSync(imageFile).isFile()
        ) {
          errors.push(`${at}: screenshot file not found: ${image}`);
        }
      }
    }

    if (url) {
      if (seen.has(url)) {
        errors.push(`${at}: duplicate of an earlier entry`);
      }
      seen.add(url);
    }

    const entry = {
      author,
      title,
      url,
      handle,
      profile,
      kind,
      image,
      alt: String(item.alt || ""),
      why: String(item.why || "")
    };

    if (kind === "screenshot" && !entry.alt) {
      entry.alt = handle
        ? `Screenshot of a post by ${author} (@${handle}) on X`
        : `Screenshot of content by ${author}`;
    }

    (item.draft ? drafts : entries).push(entry);
  });

  if (errors.length) throw new Error(errors.join("\n"));

  entries.forEach((entry, index) => {
    entry.anchor = `x-${index + 1}`;
  });

  if (!entries.length) {
    console.warn(
      `Best of X: ${label} has no published entries, so the section is skipped. ` +
      'Check that "entries" is a list and that nothing is marked "draft": true.'
    );
  } else {
    console.log(
      `Best of X: ${entries.length} published from ${label}` +
      (drafts.length ? ` (${drafts.length} draft hidden)` : "")
    );
  }

  return {
    title: String(raw.title || "Best of X"),
    intro: String(raw.intro || ""),
    entries
  };
}

function renderXAuthor(entry) {
  const profile = entry.profile ||
    (entry.handle ? `https://x.com/${entry.handle}` : "");

  const author = escape(entry.author);

  if (!profile) return author;

  return `<a class="x-author"
    href="${escape(profile)}"
    target="_blank"
    rel="noopener noreferrer">${author}</a>`;
}

function renderXItem(entry) {
  const author = renderXAuthor(entry);

  return `
    <li class="x-item" id="${escape(entry.anchor)}">
      <a href="${escape(entry.url)}" target="_blank"
        rel="noopener noreferrer">${escape(entry.title)}</a>

      <span class="meta">by ${author}</span>${
        entry.why
          ? `<span class="resource-why">${escape(entry.why)}</span>`
          : ""
      }
    </li>`;
}

function renderXCard(entry, hidden = false) {
  const caption = [
    entry.title,
    `by ${entry.author}`
  ].filter(Boolean).join(" — ");

  return `
    <figure class="x-card" id="${escape(entry.anchor)}"
      data-url="${escape(entry.url)}"
      data-caption="${escape(caption)}"${hidden ? " hidden" : ""}>

      <a class="x-zoom"
        href="${escape(entry.url)}"
        target="_blank"
        rel="noopener noreferrer"
        aria-label="Open the original content by ${escape(entry.author)}">

        <img src="${escape(entry.image)}"
          alt="${escape(entry.alt)}"
          loading="lazy"
          decoding="async">
      </a>

      <figcaption>
        ${escape(entry.title)}

        <span class="meta">
          by ${renderXAuthor(entry)} &middot;
          <a href="${escape(entry.url)}"
            target="_blank"
            rel="noopener noreferrer">view original</a>
        </span>
      </figcaption>
    </figure>`;
}

function renderXTeaser(collection, newBadge = "") {
  if (!collection || !collection.entries.length) return "";

  const articles = collection.entries.filter(entry => entry.kind === "article");
  const shots = collection.entries.filter(entry => entry.kind === "screenshot");

  const list = articles.length
    ? `
      <ul class="x-list">${articles.slice(0, 5).map(renderXItem).join("")}
      </ul>`
    : "";

  const grid = shots.length
    ? `
      <h3 class="x-subhead">Screenshots</h3>
      <div class="x-grid x-teaser-grid" data-shuffle data-limit="3">${shots.map((entry, index) => renderXCard(entry, index >= 3)).join("")}
      </div>`
    : "";

  return `
    <section id="best-of-x" class="x-section" aria-labelledby="x-title">
      <h2 id="x-title">${escape(collection.title)}${newBadge ? ` ${newBadge}` : ""}</h2>
      <p>Banger articles and screenshots from X, collected in one place.</p>${list}${grid}
      <p class="x-more">
        <a href="x.html">See all ${collection.entries.length} ${articles.length && shots.length ? "posts" : shots.length ? "screenshots" : "articles"} on the ${escape(collection.title)} page</a>
      </p>
    </section>`;
}

function renderXPage(collection) {
  const articles = collection.entries.filter(entry => entry.kind === "article");
  const shots = collection.entries.filter(entry => entry.kind === "screenshot");

  const articleHtml = articles.length
    ? `
    <section class="x-section" aria-labelledby="x-articles">
      <h2 id="x-articles">Banger articles</h2>
      <ul class="x-list">${articles.map(renderXItem).join("")}
      </ul>
    </section>`
    : "";

  const shotHtml = shots.length
    ? `
    <section class="x-section" aria-labelledby="x-shots">
      <div class="x-section-head">
        <h2 id="x-shots">Banger screenshots</h2>
        <button class="x-shuffle" type="button" data-target="#x-shot-grid" hidden>Shuffle</button>
      </div>
      <div class="x-grid" id="x-shot-grid" data-shuffle>${shots.map(entry => renderXCard(entry)).join("")}
      </div>
    </section>`
    : "";

  return { articleHtml, shotHtml };
}

function build() {
  const catalog = loadCatalog();
  const site = readSite();
  const xCollection = loadXCollection();

  if (process.argv.includes("--validate")) {
    console.log(
      `Valid: ${catalog.subjects.length} subjects, ` +
      `${catalog.entries.length} entries.`
    );
    return;
  }

  const hasX = Boolean(xCollection && xCollection.entries.length);
  const xLink = hasX ? '<a href="x.html">Best of X</a>' : "";
  const newBadge = site.badges.new ? renderBadge("new", "New", 30, 15) : "";

  const xNavItem = hasX
    ? `<span class="nav-item">${xLink}${newBadge}</span>`
    : "";

  const recent = recentEntries(catalog.entries);

  const availableFormats = new Set(
    catalog.entries.map(entry => entry.format)
  );

  const hasOg = fs.existsSync(path.join(ROOT, "images", "og.png"));

  const read = name => fs.readFileSync(path.join(__dirname, name), "utf8");

  const homeTemplate = read("template.html");
  const subjectTemplate = read("subject.html");

  const submit = site.submit
    ? `<a href="${escape(site.submit)}">Submit a resource</a>`
    : "";

  const donateSection = renderDonate(site);
  const rssIcon = renderRssIcon(site.badges.rss);

  const flag = site.badges.canada
    ? ` ${renderBadge("canada", "Canadian flag", 32, 25)}`
    : "";

  const contactHref = site.email ? `mailto:${site.email}` : site.submit;

  const contactLink = contactHref
    ? `<a class="contact-link" href="${escape(contactHref)}">${site.badges.mail ? renderBadge("mail", "", 45, 52) : ""}<span>Contact</span></a>`
    : "";

  const sourceLink = site.source
    ? `<a href="${escape(site.source)}" rel="noopener noreferrer">Source code</a>`
    : "";

  const supportHref = donateSection
    ? "index.html#support"
    : site.support;

  const support = supportHref
    ? `<a href="${escape(supportHref)}">Support</a>`
    : "";

  const supportButton = supportHref
    ? `<a class="donate-button" href="${escape(supportHref)}">Support</a>`
    : "";


const HOME_SCRIPTS = ["search.js", "support.js", "verse.js", "x.js"];

const scriptTags = list =>
[
  ...(list === true ? HOME_SCRIPTS : list || []),
  "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2",
  "presence-config.js",
  "presence.js",
  "snow.js"
]
  .map(file => `<script src="${escape(file)}" defer></script>`)
  .join("\n  ");


  const head = (title, description, file, script) => `
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escape(title)}</title>
  <meta name="description" content="${escape(description)}">
  <meta name="theme-color" content="#fbf8f1">
  <link rel="canonical" href="${escape(new URL(file, site.base).href)}">
  <link rel="stylesheet" href="style.css">
  <link rel="alternate" type="application/rss+xml" title="${escape(site.title)}: recently added" href="${escape(new URL("feed.xml", site.base).href)}">
  <link rel="icon" type="image/webp" href="images/B.webp">
  <link rel="apple-touch-icon" href="images/B.webp">
  <meta property="og:type" content="website">
  <meta property="og:title" content="${escape(title)}">
  <meta property="og:description" content="${escape(description)}">
  <meta property="og:url" content="${escape(new URL(file, site.base).href)}">
  ${hasOg ? `<meta property="og:image" content="${escape(new URL("images/og.png", site.base).href)}">
  <meta name="twitter:card" content="summary_large_image">` : `<meta name="twitter:card" content="summary">`}
  ${scriptTags(script)}`;

  const banner = `
  <a class="skip-link" href="#main">Skip to content</a>

  <aside class="reader-art" aria-hidden="true">
    <img src="images/gigachad.webp" alt="" width="520" height="646" decoding="async">
  </aside>

  <header class="site-header">
    <div class="container header-inner">
    <a class="brand" href="index.html">
  <img class="brand-logo" src="images/logo.webp" alt="Bookmaxxing">
  <img class="brand-hat" src="images/hat.png" alt="" aria-hidden="true">
  </a>

      <nav class="main-nav" aria-label="Main navigation">
        <a href="index.html#contents">Subjects</a>
        ${xNavItem}
        <a href="index.html#about">About</a>
        ${submit}
        ${supportButton}
      </nav>
    </div>
  </header>`;

  const footer = `
  <footer class="site-footer">
    <div class="container">
      <p><strong>${escape(site.title)}</strong>. For the endlessly curious.</p>
      <p class="made-by">Made with <span role="img" aria-label="love">❤️</span> by ${site.author.url ? `<a href="${escape(site.author.url)}" rel="noopener">${escape(site.author.name)}</a>` : escape(site.author.name)}${flag}</p>

      <nav class="footer-links" aria-label="Footer navigation">
        ${submit}
        ${sourceLink}
        ${contactLink}
        ${support}
        <a href="feed.xml">${rssIcon}RSS</a>
        <a href="#top">Back to top ↑</a>
      </nav>
      <p class="meta">© ${new Date().getUTCFullYear()} ${escape(site.title)}. Linked works belong to their respective creators.</p>
    </div>
  </footer>`;

  const fill = (template, values) =>
    template.replace(/\{\{([A-Z_]+)\}\}/gu, (_, key) => {
      if (!Object.hasOwn(values, key)) {
        throw new Error(`Unknown template placeholder: ${key}`);
      }

      return values[key];
    });

  const verseHtml = renderVerse(site);
  const xTeaser = renderXTeaser(xCollection);

  for (const [key, html, what] of [
    ["VERSE", verseHtml, "the verses"],
    ["DONATE", donateSection, "the support section"],
    ["X_SECTION", xTeaser, "the Best of X section"]
  ]) {
    if (html && !homeTemplate.includes(`{{${key}}}`)) {
      throw new Error(
        `src/template.html is missing {{${key}}}, so ${what} would not ` +
        "appear. Add it back, or use the template.html that came with this build."
      );
    }
  }

  fs.rmSync(OUTPUT, { recursive: true, force: true });
  fs.mkdirSync(OUTPUT, { recursive: true });

    // Generate public Supabase configuration.
  const supabaseConfig = {
    url: process.env.SUPABASE_URL || "",
    key: process.env.SUPABASE_PUBLISHABLE_KEY || ""
  };

  if (supabaseConfig.url && supabaseConfig.key) {
    const url = new URL(supabaseConfig.url);

    if (url.protocol !== "https:") {
      throw new Error("SUPABASE_URL must use HTTPS.");
    }
  }

  fs.writeFileSync(
    path.join(OUTPUT, "presence-config.js"),
    `window.BOOKMAXXING_SUPABASE = ${JSON.stringify(supabaseConfig)};\n`
  );

  // Home page
  const homeTitle = `${site.title} — ${site.tagline}`;

  fs.writeFileSync(path.join(OUTPUT, "index.html"), fill(homeTemplate, {
    HEAD: head(homeTitle, site.description, "index.html", true),
    BANNER: banner,
    FOOTER: footer,
    TITLE: escape(site.title),
    TAGLINE: escape(site.tagline),
    RESOURCE_COUNT: catalog.entries.length.toLocaleString("en-US"),
    SUBJECT_COUNT: String(catalog.subjects.length),
    CONTENTS: renderContents(catalog),
    RECENT: renderRecent(recent, rssIcon, newBadge),
    DONATE: donateSection,
    VERSE: verseHtml,
    X_SECTION: xTeaser,
    SUBJECT_OPTIONS: catalog.subjects.map(subject =>
      `<option value="${escape(subject.id)}">${escape(subject.title)}</option>`
    ).join("\n"),
    FORMAT_OPTIONS: Object.entries(FORMAT_LABELS)
      .filter(([key]) => availableFormats.has(key))
      .map(([key, label]) =>
        `<option value="${escape(key)}">${escape(label)}</option>`
      ).join("\n")
  }));

  // One page per subject
  catalog.subjects.forEach((subject, index) => {
    const entries = catalog.entries.filter(
      entry => entry.subject === subject.id
    );

    const group = catalog.groups.find(item => item.id === subject.group);

    const body = renderSubjectBody(
      subject,
      entries,
      catalog,
      index,
      newBadge
    );

    const description =
      `${entries.length} curated resources on ${subject.title}: ` +
      `books, articles, papers, courses and more.`;

    fs.writeFileSync(
      path.join(OUTPUT, pageUrl(subject.id)),
      fill(subjectTemplate, {
        HEAD: head(
          `${subject.title} — ${site.title}`,
          description,
          pageUrl(subject.id),
          false
        ),
        BANNER: banner,
        FOOTER: footer,
        SUBJECT_ID: escape(subject.id),
        SUBJECT_TITLE: escape(subject.title),
        GROUP_TITLE: escape(group ? group.title : ""),
        COUNT: String(entries.length),
        JUMP: body.jump,
        SECTIONS: body.sections,
        RELATED: body.related,
        NEIGHBOURS: body.neighbours
      })
    );
  });

  // Best of X page
  if (hasX) {
    const x = renderXPage(xCollection);
    const count = xCollection.entries.length;

    fs.writeFileSync(
      path.join(OUTPUT, "x.html"),
      fill(read("collection.html"), {
        HEAD: head(
          `${xCollection.title} — ${site.title}`,
          `${count} banger articles and screenshots from X, collected in one place.`,
          "x.html",
          ["x.js"]
        ),
        BANNER: banner,
        FOOTER: footer,
        TITLE: escape(xCollection.title),
        INTRO: escape(xCollection.intro),
        COUNT_LINE: `${count} ${count === 1 ? "post" : "posts"}`,
        ARTICLES: x.articleHtml,
        SCREENSHOTS: x.shotHtml
      })
    );
  }

  // Search index, loaded on demand by search.js
  fs.writeFileSync(
    path.join(OUTPUT, "search-index.json"),
    JSON.stringify(catalog.entries.map(entry => ({
      t: entry.title,
      c: entry.creator || "",
      y: entry.year === undefined ? "" : String(entry.year),
      k: entry.type,
      f: entry.format,
      s: entry.subject,
      n: entry.subjectTitle,
      w: entry.why,
      u: entry.url,
      a: entry.anchor
    })))
  );

  fs.writeFileSync(path.join(OUTPUT, "feed.xml"), renderFeed(site, recent));


  for (const file of [
    "style.css",
    "search.js",
    "support.js",
    "verse.js",
    "x.js",
    "presence.js",
    "snow.js"
  ]) {
    fs.copyFileSync(path.join(__dirname, file), path.join(OUTPUT, file));
  }

  const images = path.join(ROOT, "images");

  if (fs.existsSync(images)) {
    fs.cpSync(images, path.join(OUTPUT, "images"), { recursive: true });
  }

  const urls = [
    "index.html",
    ...(hasX ? ["x.html"] : []),
    ...catalog.subjects.map(subject => pageUrl(subject.id))
  ].map(file => `  <url>\n    <loc>${xml(new URL(file === "index.html" ? "" : file, site.base).href)}</loc>\n  </url>`);

  fs.writeFileSync(
    path.join(OUTPUT, "sitemap.xml"),
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join("\n")}\n</urlset>\n`
  );

  fs.writeFileSync(
    path.join(OUTPUT, "robots.txt"),
    `User-agent: *\nAllow: /\n\nSitemap: ${new URL("sitemap.xml", site.base).href}\n`
  );

  console.log(
    `Built dist/: home + ${catalog.subjects.length} subject pages, ` +
    `${catalog.entries.length} entries.`
  );
}

try {
  build();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}