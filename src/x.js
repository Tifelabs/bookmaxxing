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

  function build() {
    dialog = document.createElement("dialog");
    dialog.className = "x-lightbox";
    dialog.setAttribute("aria-label", "Screenshot viewer");

    dialog.innerHTML =
      '<div class="x-lightbox-inner">' +
        '<div class="x-lightbox-bar">' +
          '<span class="x-lightbox-count" aria-live="polite"></span>' +
          '<button type="button" class="x-lightbox-close">Close</button>' +
        "</div>" +
        '<div class="x-lightbox-stage">' +
          '<button type="button" class="x-lightbox-nav" data-step="-1" aria-label="Previous screenshot">\u2039</button>' +
          '<img class="x-lightbox-img" alt="">' +
          '<button type="button" class="x-lightbox-nav" data-step="1" aria-label="Next screenshot">\u203a</button>' +
        "</div>" +
        '<p class="x-lightbox-caption"></p>' +
        '<a class="x-lightbox-original" target="_blank" rel="noopener">View the original post on X</a>' +
      "</div>";

    document.body.append(dialog);

    image = dialog.querySelector(".x-lightbox-img");
    caption = dialog.querySelector(".x-lightbox-caption");
    count = dialog.querySelector(".x-lightbox-count");
    original = dialog.querySelector(".x-lightbox-original");
    previous = dialog.querySelector('[data-step="-1"]');
    next = dialog.querySelector('[data-step="1"]');

    dialog.querySelector(".x-lightbox-close")
      .addEventListener("click", () => dialog.close());

    dialog.querySelectorAll(".x-lightbox-nav").forEach(button => {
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