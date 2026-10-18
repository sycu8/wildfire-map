const blocked: typeof fetch = (input) => {
  const target = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
  throw new Error(`Unexpected live network call: ${target}`);
};

globalThis.fetch = blocked;
