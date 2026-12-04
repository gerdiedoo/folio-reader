import { CatalogError, catalogCancelled, catalogRequest } from './catalogRequest';

export interface OpenLibraryRequestOptions { timeoutMs?: number; attempts?: 1 | 2 }

/** Anonymous Open Library access is serialized and spaced; public metadata only. */
export function createOpenLibraryRequest(request = catalogRequest, clock = Date.now, schedule = setTimeout) {
  const cache = new Map<string, { value: unknown; at: number }>();
  let tail = Promise.resolve(), nextAt = 0;
  let blocked: { kind: 'rate' | 'service'; status?: number; until: number } | undefined;
  const checkCooldown = () => {
    if (blocked && clock() < blocked.until) throw new CatalogError(blocked.kind, blocked.status, blocked.until - clock());
  };
  return async (url: string, signal?: AbortSignal, options: OpenLibraryRequestOptions = {}): Promise<unknown> => {
    if (signal?.aborted) throw catalogCancelled();
    const cached = cache.get(url);
    if (cached && clock() - cached.at < 120000) return cached.value;
    checkCooldown();
    let onAbort: () => void = () => {};
    const cancelled = new Promise<never>((_resolve, reject) => {
      onAbort = () => reject(catalogCancelled());
      signal?.addEventListener('abort', onAbort, { once: true });
    });
    const work = tail.then(async () => {
      if (signal?.aborted) throw catalogCancelled();
      checkCooldown();
      for (let attempt = 0; attempt < (options.attempts ?? 2); attempt++) {
        const delay = Math.max(0, nextAt - clock());
        if (delay) await new Promise<void>(resolve => schedule(resolve, delay));
        if (signal?.aborted) throw catalogCancelled();
        checkCooldown();
        nextAt = clock() + 1100;
        try {
          // Search can exceed the generic ten-second provider deadline. Each
          // attempt has its own slot; no immediate transport-level retry.
          const value = await request(url, 'json', signal, 1, options.timeoutMs ?? 25000);
          if (signal?.aborted) throw catalogCancelled();
          cache.set(url, { value, at: clock() });
          if (cache.size > 100) cache.delete(cache.keys().next().value!);
          return value;
        } catch (error) {
          if (signal?.aborted) throw catalogCancelled();
          if (error instanceof CatalogError && (error.kind === 'rate' || error.retryAfterMs !== undefined)) {
            blocked = { kind: error.kind === 'rate' ? 'rate' : 'service', status: error.status, until: clock() + Math.max(1100, error.retryAfterMs ?? 60000) };
            throw error;
          }
          const transient = error instanceof CatalogError && (error.kind === 'network' || error.kind === 'service' && (error.status ?? 0) >= 500);
          // Timeouts and rate limits need explicit retry, rather than another
          // long wait or an extra request while the service is limiting access.
          if (attempt + 1 >= (options.attempts ?? 2) || !transient) throw error;
        }
      }
      throw new CatalogError('network');
    });
    tail = work.then(() => undefined, () => undefined);
    try { return await Promise.race([work, cancelled]); }
    finally { signal?.removeEventListener('abort', onAbort); }
  };
}
export const requestOpenLibrary = createOpenLibraryRequest();
