"use strict";

(function () {
  const form = document.getElementById("filters");
  const query = document.getElementById("q");
  const subjectFilter = document.getElementById("subject");
  const formatFilter = document.getElementById("format");
  const count = document.getElementById("count");
  const panel = document.getElementById("results");
  const list = document.getElementById("result-list");

  if (!form || !query || !subjectFilter || !formatFilter ||
      !count || !panel || !list) return;

  const LIMIT = 80;
  let entries = null;
  let loading = null;

  form.hidden = false;

  function normalize(value) {
    return String(value || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/gu, "")
      .toLowerCase()
      .replace(/\s+/gu, " ")
      .trim();
  }

  function load() {
    if (entries) return Promise.resolve(entries);
    if (loading) return loading;

    loading = fetch("search-index.json")
      .then(response => {
        if (!response.ok) throw new Error("Index unavailable");
        return response.json();
      })
      .then(data => {
        entries = data.map(entry => ({
          ...entry,
          text: normalize(
            `${entry.t} ${entry.c} ${entry.y} ${entry.k} ${entry.n} ${entry.w}`
          )
        }));
        return entries;
      })
      .catch(error => {
        loading = null;
        throw error;
      });

    return loading;
  }

  function item(entry) {
    const li = document.createElement("li");
    li.className = "resource";

    const title = document.createElement("a");
    title.className = "resource-title";
    title.href = entry.u;
    title.textContent = entry.t;
    li.append(title);

    const meta = [entry.c, entry.y, entry.k.replace(/-/g, " ")]
      .filter(Boolean)
      .join(" · ");

    const metaEl = document.createElement("span");
    metaEl.className = "resource-meta";
    metaEl.textContent = meta;
    li.append(metaEl);

    const why = document.createElement("span");
    why.className = "resource-why";
    why.textContent = entry.w;
    li.append(why);

    const where = document.createElement("a");
    where.className = "result-subject";
    where.href = `${entry.s}.html#${entry.a}`;
    where.textContent = entry.n;
    li.append(" ", where);

    return li;
  }

  function render(matches) {
    list.replaceChildren(...matches.slice(0, LIMIT).map(item));

    count.textContent = matches.length === 0
      ? "No matching resources."
      : matches.length > LIMIT
        ? `${matches.length} results. Showing the first ${LIMIT}; add a word to narrow them.`
        : `${matches.length} ${matches.length === 1 ? "result" : "results"}.`;
  }

  async function run() {
    const terms = normalize(query.value).split(" ").filter(Boolean);
    const subject = subjectFilter.value;
    const format = formatFilter.value;

    if (!terms.length && !subject && !format) {
      panel.hidden = true;
      list.replaceChildren();
      count.textContent = "";
      return;
    }

    try {
      const data = await load();

      const matches = data.filter(entry =>
        (!subject || entry.s === subject) &&
        (!format || entry.f === format) &&
        terms.every(term => entry.text.includes(term))
      );

      panel.hidden = false;
      render(matches);
    } catch {
      panel.hidden = true;
      count.textContent =
        "Search could not load. Open the site from a web server, or browse by subject.";
    }
  }

  query.addEventListener("input", run);
  subjectFilter.addEventListener("change", run);
  formatFilter.addEventListener("change", run);

  form.addEventListener("submit", event => {
    event.preventDefault();
    run();
  });

  form.addEventListener("reset", () => setTimeout(run, 0));

  // Start loading the index when the field gets focus.
  query.addEventListener("focus", () => load().catch(() => {}), { once: true });
})();