// Serve the last successful result when a read fails, so one failed query does not blank the store.
export function withLastGood<T>(label: string, load: () => Promise<T>, empty: T): () => Promise<T> {
  let lastGood: { value: T } | null = null;
  return async () => {
    try {
      const value = await load();
      lastGood = { value };
      return value;
    } catch (error) {
      console.error(`[store] ${label} read failed, serving ${lastGood ? "last good copy" : "empty result"}`, error);
      return lastGood ? lastGood.value : empty;
    }
  };
}
