import type { Session, SupabaseClient } from '@supabase/supabase-js';

type Identity = { user: Pick<Session['user'], 'id' | 'email' | 'user_metadata'> } | null;

/** Only selects a local namespace. Never use this as authority for a cloud request. */
export function deviceIdentity(raw: string | null): Identity {
  if (raw === null) return null;
  const saved = JSON.parse(raw);
  const user = saved?.user;
  if (typeof user?.id !== 'string' || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(user.id) ||
      typeof saved.access_token !== 'string' || !saved.access_token ||
      typeof saved.refresh_token !== 'string' || !saved.refresh_token || !Number.isFinite(saved.expires_at)) {
    throw Error('Unreadable device session');
  }
  return { user: { id: user.id, email: user.email, user_metadata: user.user_metadata ?? {} } };
}

/** Expired tokens can take minutes to refresh. Read the SDK's own persisted
 * session in parallel, without maintaining a second, potentially stale login. */
export function watchAccountSession(
  auth: SupabaseClient['auth'],
  onSession: (session: Identity) => void,
  onError: () => void,
  readDevice?: () => Promise<Identity>,
) {
  let active = true, receivedEvent = false, resolved = false, generation = 0;
  const local = async () => {
    const current = ++generation;
    try {
      const identity = await readDevice!();
      if (active && current === generation) { resolved = true; onSession(identity); }
    } catch { if (active && current === generation && !resolved) onError(); }
  };
  const accept = (session: Session | null) => {
    generation++;
    resolved = true;
    onSession(session);
  };
  const { data: listener } = auth.onAuthStateChange((event, session) => {
    if (!active || (receivedEvent && event === 'INITIAL_SESSION')) return;
    receivedEvent = true;
    // The SDK also emits INITIAL_SESSION(null) on a retryable refresh error.
    if (event === 'INITIAL_SESSION' && !session && readDevice) void local();
    else accept(session);
  });
  if (readDevice && !receivedEvent) void local();
  void auth.getSession().then(({ data, error }) => {
    if (!active || receivedEvent) return;
    if (error) { if (!readDevice) onError(); }
    else if (!data.session && readDevice) void local();
    else accept(data.session);
  }).catch(() => { if (active && !receivedEvent && !readDevice) onError(); });
  return () => { active = false; listener.subscription.unsubscribe(); };
}
