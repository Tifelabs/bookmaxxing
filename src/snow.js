
"use strict";

(() => {
  const now = new Date();
  const month = now.getMonth();
  const day = now.getDate();

  // Run only from December 20 through December 26.
  if (month !== 11 || day < 20 || day > 26) return;

  // Respect accessibility preferences.
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    return;
  }

  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d", { alpha: true });

  if (!context) return;

  canvas.className = "snowfall";
  canvas.setAttribute("aria-hidden", "true");
  document.body.appendChild(canvas);

  let width = 0;
  let height = 0;
  let animationFrame = 0;

  const particleCount = window.innerWidth < 600 ? 24 : 48;

  const flakes = Array.from({ length: particleCount }, () => ({
    x: Math.random() * window.innerWidth,
    y: Math.random() * window.innerHeight,
    radius: Math.random() * 2.5 + 1.2,
    speed: Math.random() * 1.2 + 0.6,
    drift: Math.random() * 0.8 - 0.4,
    opacity: Math.random() * 0.4 + 0.5
  }));

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);

    width = window.innerWidth;
    height = window.innerHeight;

    canvas.width = width * dpr;
    canvas.height = height * dpr;
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;

    context.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function animate() {
    context.clearRect(0, 0, width, height);

    for (const flake of flakes) {
      context.beginPath();
      context.arc(flake.x, flake.y, flake.radius, 0, Math.PI * 2);

      context.fillStyle = `rgba(255, 255, 255, ${flake.opacity})`;
      context.fill();

      flake.y += flake.speed;
      flake.x += flake.drift;

      if (flake.y > height + 5) {
        flake.y = -5;
        flake.x = Math.random() * width;
      }

      if (flake.x > width + 5) flake.x = -5;
      if (flake.x < -5) flake.x = width + 5;
    }

    animationFrame = requestAnimationFrame(animate);
  }

  function handleVisibility() {
    if (document.hidden) {
      cancelAnimationFrame(animationFrame);
      animationFrame = 0;
    } else if (!animationFrame) {
      animate();
    }
  }

  resize();
  animate();

  window.addEventListener("resize", resize, { passive: true });
  document.addEventListener("visibilitychange", handleVisibility);
})();
