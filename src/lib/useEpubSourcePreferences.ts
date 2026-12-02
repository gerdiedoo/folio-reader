import { useEffect, useMemo, useRef, useState } from 'react';
import { createEpubSourcePreferencesStore, EPUB_SOURCE_IDS, type EpubSourceControls, type EpubSourceId, type EpubSourcePreferences } from './epubSourcePreferences';
import type { LocalStore } from './localStore';

/** One controller per reading space, shared by Settings, Browse, and details. */
export function useEpubSourcePreferences(storage: LocalStore): EpubSourceControls {
  const store = useMemo(() => createEpubSourcePreferencesStore(storage), [storage]);
  const [value, setValue] = useState<EpubSourcePreferences>({ version: 1, enabled: [...EPUB_SOURCE_IDS] });
  const [status, setStatus] = useState<EpubSourceControls['status']>('loading');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const current = useRef(value), statusRef = useRef(status);
  const pending = useRef(false), mounted = useRef(true);
  const updateStatus = (next: EpubSourceControls['status']) => { statusRef.current = next; setStatus(next); };
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => {
    let alive = true;
    updateStatus('loading'); setError(null);
    void store.load().then(saved => {
      if (alive) { current.current = saved; setValue(saved); updateStatus('ready'); }
    }, () => {
      if (alive) { updateStatus('error'); setError('Book-source choices could not be loaded. Retry before checking sources.'); }
    });
    return () => { alive = false; };
  }, [store, attempt]);

  const toggle = async (id: EpubSourceId, enabled: boolean) => {
    if (!mounted.current || pending.current || statusRef.current !== 'ready' || !EPUB_SOURCE_IDS.includes(id)) return false;
    pending.current = true; setSaving(true); updateStatus('loading'); setError(null);
    const next = { version: 1 as const, enabled: EPUB_SOURCE_IDS.filter(source => source === id ? enabled : current.current.enabled.includes(source)) };
    try {
      const saved = await store.save(next);
      if (!mounted.current) return false;
      current.current = saved; setValue(saved); updateStatus('ready'); return true;
    } catch {
      if (mounted.current) { updateStatus('error'); setError('The source change could not be confirmed. Retry loading your choices.'); }
      return false;
    } finally {
      pending.current = false; if (mounted.current) setSaving(false);
    }
  };
  return { enabled: value.enabled, status, saving, error, toggle,
    retry: () => { if (!pending.current && mounted.current) setAttempt(previous => previous + 1); } };
}
