"use strict";

// The page's only channel: one MessagePort, handed over by the Atlas once.
const atlas = (() => {
  const MAX_IN_FLIGHT = 8;
  const waiting = new Map(); // id -> {resolve, reject}
  const queue = [];
  let port = null;
  let last = 0;

  function setTheme(theme) {
    document.documentElement.dataset.theme = theme === "dark" ? "dark" : "light";
  }

  function pump() {
    while (port && queue.length && waiting.size < MAX_IN_FLIGHT) {
      const { tool, args, resolve, reject } = queue.shift();
      const id = ++last;
      waiting.set(id, { resolve, reject });
      port.postMessage({ id, tool, args });
    }
  }

  function receive({ data }) {
    if (data.type === "cartographer:theme") return setTheme(data.theme);
    const call = waiting.get(data.id);
    if (!call) return;
    waiting.delete(data.id);
    if (data.error) call.reject(new Error(data.error.message));
    else {
      try {
        call.resolve(JSON.parse(data.result));
      } catch (error) {
        call.reject(error);
      }
    }
    pump();
  }

  window.addEventListener("message", (event) => {
    if (port || event.source !== window.parent || event.data?.type !== "cartographer:init") return;
    port = event.ports[0];
    port.onmessage = receive;
    setTheme(event.data.theme);
    pump();
  });
  window.parent.postMessage({ type: "cartographer:ready", version: 2 }, "*");

  return {
    call(tool, args) {
      return new Promise((resolve, reject) => {
        queue.push({ tool, args, resolve, reject });
        pump();
      });
    },
  };
})();
