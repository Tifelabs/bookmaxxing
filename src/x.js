"use strict";

(function () {
  /* ---------- Shuffle ---------- */

  const grids = [...document.querySelectorAll("[data-shuffle]")];

  function shuffle(grid) {
    const cards = [...grid.children];

    // Fisher-Yates shuffle.
    for (let i = cards.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [cards[i], cards[j]] = [cards[j], cards[i]];
    }

    // A limit means "only show this many", used on the home page.
    const limit = Number(grid.dataset.limit) || 0;

    cards.forEach((card, index) => {
      grid.append(card);
      card.hidden = limit > 0 && index >= limit;
    });
  }

  grids.forEach(shuffle);

  document.querySelectorAll(".x-shuffle").forEach(button => {
    const target = document.querySelector(button.dataset.target);

    if (!target) return;

    button.hidden = false;
    button.addEventListener("click", () => shuffle(target));
  });

  /* ---------- Click to enlarge ---------- */

  const zoomLinks = [...document.querySelectorAll(".x-zoom")];

  // Without <dialog> support, the image keeps linking to the original post.
  if (!zoomLinks.length || typeof HTMLDialogElement !== "function" ||
      typeof HTMLDialogElement.prototype.showModal !== "function") return;

  let dialog;
  let image;
  let caption;
  let count;
  let original;
  let previous;
  let next;
  let group = [];
  let index = 0;
  let opener = null;

  function make(tag, className, text) {
    const node = document.createElement(tag);

    if (className) node.className = className;
    if (text) node.textContent = text;

    return node;
  }

  function control(className, label, text) {
    const button = make("button", className, text);

    button.type = "button";
    if (label) button.setAttribute("aria-label", label);

    return button;
  }
  function build() {
    dialog = document.createElement("dialog");
    dialog.className = "x-lightbox";
    dialog.setAttribute("aria-label", "Screenshot viewer");

    const inner = document.createElement("div");
    inner.className = "x-lightbox-inner";

    const bar = document.createElement("div");
    bar.className = "x-lightbox-bar";

    count = document.createElement("span");
    count.className = "x-lightbox-count";
    count.setAttribute("aria-live", "polite");

    const close = document.createElement("button");
    close.type = "button";
    close.className = "x-lightbox-close";
    close.textContent = "Close";

    bar.append(count, close);

    const stage = document.createElement("div");
    stage.className = "x-lightbox-stage";

    previous = document.createElement("button");
    previous.type = "button";
    previous.className = "x-lightbox-nav";
    previous.dataset.step = "-1";
    previous.setAttribute("aria-label", "Previous screenshot");
    previous.textContent = "\u2039";

    image = document.createElement("img");
    image.className = "x-lightbox-img";
    image.alt = "";

    next = document.createElement("button");
    next.type = "button";
    next.className = "x-lightbox-nav";
    next.dataset.step = "1";
    next.setAttribute("aria-label", "Next screenshot");
    next.textContent = "\u203a";

    stage.append(previous, image, next);

    caption = document.createElement("p");
    caption.className = "x-lightbox-caption";

    original = document.createElement("a");
    original.className = "x-lightbox-original";
    original.target = "_blank";
    original.rel = "noopener noreferrer";
    original.textContent = "View the original post on X";

    bar.append(count, close);
    stage.append(previous, image, next);
    inner.append(bar, stage, caption, original);
    dialog.append(inner);
    document.body.append(dialog);

    close.addEventListener("click", () => dialog.close());

    [previous, next].forEach(button => {
      button.addEventListener("click", () => {
        show(index + Number(button.dataset.step));
      });
    });

    // A click outside the picture lands on the dialog itself.
    dialog.addEventListener("click", event => {
      if (event.target === dialog) dialog.close();
    });

    dialog.addEventListener("keydown", event => {
      if (event.key === "ArrowLeft") show(index - 1);
      if (event.key === "ArrowRight") show(index + 1);
    });

    dialog.addEventListener("close", () => {
      document.documentElement.classList.remove("x-lightbox-open");
      image.removeAttribute("src");

      if (opener) opener.focus();
    });
  }

  function show(position) {
    if (!group.length) return;

    index = (position + group.length) % group.length;

    const card = group[index];
    const thumbnail = card.querySelector("img");

    image.src = thumbnail.currentSrc || thumbnail.src;
    image.alt = thumbnail.alt;
    caption.textContent = card.dataset.caption || "";
    original.href = card.dataset.url || "#";
    count.textContent = group.length > 1
      ? `${index + 1} of ${group.length}`
      : "";

    previous.hidden = group.length < 2;
    next.hidden = group.length < 2;
  }

  function open(card, trigger) {
    if (!dialog) build();

    // Browse among the screenshots that are showing in the same grid.
    const grid = card.parentElement;

    group = [...grid.children].filter(item => !item.hidden);
    opener = trigger;

    show(group.indexOf(card));

    document.documentElement.classList.add("x-lightbox-open");
    dialog.showModal();
  }

  zoomLinks.forEach(link => {
    const card = link.closest(".x-card");
    const who = (card && card.dataset.caption) || "screenshot";

    link.setAttribute("role", "button");
    link.setAttribute("aria-haspopup", "dialog");
    link.setAttribute("aria-label", `Enlarge screenshot: ${who}`);

    // Space activates buttons, but not links.
    link.addEventListener("keydown", event => {
      if (event.key === " ") {
        event.preventDefault();
        link.click();
      }
    });
  });

  document.addEventListener("click", event => {
    const link = event.target.closest(".x-zoom");

    // Let modified clicks open the post in a new tab as usual.
    if (!link || event.button !== 0 || event.metaKey || event.ctrlKey ||
        event.shiftKey || event.altKey) return;

    event.preventDefault();
    open(link.closest(".x-card"), link);
  });
})();