"use strict";

(function () {
  const buttons = document.querySelectorAll("[data-copy]");
  const status = document.getElementById("copy-status");

  if (!buttons.length) return;

  function fallbackCopy(text) {
    const field = document.createElement("textarea");

    field.value = text;
    field.setAttribute("readonly", "");
    field.style.position = "fixed";
    field.style.opacity = "0";
    document.body.append(field);
    field.select();

    let copied = false;

    try {
      copied = document.execCommand("copy");
    } catch {
      copied = false;
    }

    field.remove();
    return copied;
  }

  async function copy(text) {
    if (navigator.clipboard && window.isSecureContext) {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch {
        // Fall through to the older method.
      }
    }

    return fallbackCopy(text);
  }

  buttons.forEach(button => {
    const label = button.textContent;
    let timer;

    button.setAttribute("role", "button");

    button.addEventListener("click", async event => {
      event.preventDefault();

      const copied = await copy(button.dataset.copy);

      button.textContent = copied ? "Copied ✓" : "Copy it below";

      if (status) {
        status.textContent = copied
          ? "Address copied to the clipboard."
          : "Copy failed. Select the address below and copy it by hand.";
      }

      clearTimeout(timer);

      timer = setTimeout(() => {
        button.textContent = label;
        if (status) status.textContent = "";
      }, 2200);
    });
  });
})();