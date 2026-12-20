
"use strict";

(() => {
  const status = document.getElementById("presence-status");
  const counter = document.getElementById("online-count");

  if (!status || !counter || !window.supabase) return;

  const config = window.BOOKMAXXING_SUPABASE;

  if (!config?.url || !config?.key) return;

  const client = window.supabase.createClient(
    config.url,
    config.key
  );

  function createVisitorId() {
    if (window.crypto?.getRandomValues) {
      const values = new Uint32Array(4);
      window.crypto.getRandomValues(values);

      return Array.from(values, value =>
        value.toString(16)
      ).join("-");
    }

    return (
      Date.now().toString(36) +
      "-" +
      Math.random().toString(36).slice(2)
    );
  }

  let visitorId;

  try {
    visitorId = sessionStorage.getItem(
      "bookmaxxing_presence_id"
    );

    if (!visitorId) {
      visitorId = createVisitorId();

      sessionStorage.setItem(
        "bookmaxxing_presence_id",
        visitorId
      );
    }
  } catch {
    visitorId = createVisitorId();
  }

  const channel = client.channel("bookmaxxing-presence", {
    config: {
      presence: {
        key: visitorId
      }
    }
  });

  channel.on("presence", { event: "sync" }, () => {
    const count = Object.keys(
      channel.presenceState()
    ).length;

    counter.textContent =
      count === 1
        ? "1 curious mind online"
        : `${count.toLocaleString()} curious minds online`;

    status.hidden = false;
  });

  channel.subscribe(async state => {
    if (state === "SUBSCRIBED") {
      const { error } = await channel.track({
        online: true
      });

      if (error) {
        status.hidden = true;
      }
    }

    if (
      state === "CHANNEL_ERROR" ||
      state === "TIMED_OUT" ||
      state === "CLOSED"
    ) {
      status.hidden = true;
    }
  });
})();
