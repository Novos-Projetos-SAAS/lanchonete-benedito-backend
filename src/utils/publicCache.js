// One entry per public resource and process. Never cache requests or credentials.
export function publicCache(ttlMs) {
  let current;
  return {
    clear() { current = undefined; },
    read(load) {
      const now = performance.now();
      const lifetime = typeof ttlMs === 'function' ? ttlMs() : ttlMs;
      if (current && now < current.until && now - current.start < lifetime) return current.value;
      const entry = { start: now, until: now + lifetime };
      entry.value = Promise.resolve().then(load).catch((error) => {
        if (current === entry) current = undefined;
        throw error;
      });
      current = entry;
      return entry.value;
    },
  };
}
