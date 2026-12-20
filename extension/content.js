// Content script: connects the "Save login" bar (capture.js, loaded before this file) to the extension.
(() => {
  const api = globalThis.browser ?? globalThis.chrome;
  const send = (msg) => api.runtime.sendMessage(msg).catch(() => null);
  installSaveLogin({
    remember: (partial) => send({ type: "remember", partial }),
    recall: async () => (await send({ type: "recall" }))?.candidate || null,
    forget: () => send({ type: "forget" }),
    isKnown: async (login) => (await send({ type: "isKnown", ...login }))?.known ?? false,
    save: (login) => send({ type: "saveLogin", ...login }),
  });
})();
