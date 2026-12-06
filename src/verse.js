"use strict";

(function () {
  const root = document.getElementById("verses");

  if (!root) return;

  const slides = [...root.querySelectorAll(".verse-slide")];
  const controls = root.querySelector(".verse-controls");
  const dots = [...root.querySelectorAll(".verse-dot")];
  const pause = root.querySelector(".verse-pause");

  if (slides.length < 2 || !controls || !pause) return;

  const interval = Math.max(4000, Number(root.dataset.interval) || 8000);

  // People who ask for less motion get the first verse and manual dots.
  const reduceMotion =
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  let index = 0;
  let timer = null;
  let userPaused = reduceMotion;
  let hovering = false;
  let focused = false;

  controls.hidden = false;

  function show(next) {
    index = (next + slides.length) % slides.length;

    slides.forEach((slide, number) => {
      slide.classList.toggle("is-active", number === index);
    });

    dots.forEach((dot, number) => {
      dot.setAttribute("aria-current", number === index ? "true" : "false");
    });
  }

  function stop() {
    clearInterval(timer);
    timer = null;
  }

  function start() {
    stop();

    if (userPaused || hovering || focused || document.hidden) return;

    timer = setInterval(() => show(index + 1), interval);
  }

  function label() {
    pause.textContent = userPaused ? "Play" : "Pause";
  }

  dots.forEach((dot, number) => {
    dot.addEventListener("click", () => {
      show(number);
      start();
    });
  });

  pause.addEventListener("click", () => {
    userPaused = !userPaused;
    label();
    start();
  });

  // Stop while someone is reading or using the controls.
  root.addEventListener("mouseenter", () => {
    hovering = true;
    stop();
  });

  root.addEventListener("mouseleave", () => {
    hovering = false;
    start();
  });

  root.addEventListener("focusin", () => {
    focused = true;
    stop();
  });

  root.addEventListener("focusout", () => {
    focused = false;
    start();
  });

  document.addEventListener("visibilitychange", start);

  label();
  start();
})();