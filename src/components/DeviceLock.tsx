import React, { createContext, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Modal, Pressable, Text, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Authentication from 'expo-local-authentication';

const KEY = 'folio.device.lock';
export const LockContext = createContext<{ enabled: boolean; locked: boolean; busy: boolean; toggle(): Promise<void> } | null>(null);

/** App-wide access control, separate from account auth and sync.
 * Keep mounted work alive behind the lock when switching apps. */
export function DeviceLock({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<'loading' | 'error' | 'open' | 'locked'>('loading');
  const [enabled, setEnabled] = useState(false);
  const [started, setStarted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const pending = useRef(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let alive = true;
    void AsyncStorage.getItem(KEY).then(value => {
      if (!alive) return;
      if (value !== null && value !== 'on' && value !== 'off') throw Error();
      setEnabled(value === 'on'); setStarted(value !== 'on');
      setState(value === 'on' ? 'locked' : 'open');
    }).catch(() => { if (alive) setState('error'); });
    return () => { alive = false; };
  }, [attempt]);
  useEffect(() => {
    if (!enabled) return;
    const sub = AppState.addEventListener('change', next => {
      if (next === 'background') { setNotice(''); setState('locked'); }
    });
    return () => sub.remove();
  }, [enabled]);
  async function verify(toggle: boolean) {
    if (pending.current) return;
    pending.current = true; setBusy(true); setNotice('');
    try {
      const result = await Authentication.authenticateAsync({
        promptMessage: toggle ? 'Confirm Folio lock change' : 'Unlock Folio',
        fallbackLabel: 'Use device passcode', disableDeviceFallback: false,
      });
      if (!result.success) throw Error('Authentication incomplete. Check your device screen lock and try again.');
      if (toggle) {
        await AsyncStorage.setItem(KEY, enabled ? 'off' : 'on');
        setEnabled(!enabled);
      }
      setStarted(true);
      setState(AppState.currentState === 'background' && (!toggle || !enabled) ? 'locked' : 'open');
    } finally { pending.current = false; setBusy(false); }
  }
  if (state === 'loading') return <ActivityIndicator accessibilityLabel="Checking device lock" style={{ flex: 1 }} />;
  return <LockContext.Provider value={{ enabled, locked: state === 'locked', busy, toggle: () => verify(true) }}>
    {started && children}
    {(state === 'locked' || state === 'error') && <Modal visible onRequestClose={() => {}}>
      <View accessibilityViewIsModal style={{ flex: 1, backgroundColor: '#fdf9f2', justifyContent: 'center', alignItems: 'center', padding: 24, gap: 16 }}>
        <Text accessibilityRole="header" style={{ fontSize: 24 }}>{state === 'error' ? 'Could not check the device lock' : 'Folio is locked'}</Text>
        {!!notice && <Text accessibilityRole="alert">{notice}</Text>}
        <Pressable accessibilityRole="button" disabled={busy} style={{ padding: 18, borderRadius: 16, backgroundColor: '#893414' }}
          onPress={() => {
            if (state === 'error') { setState('loading'); setAttempt(value => value + 1); }
            else void verify(false).catch(() => setNotice('Use your device credentials to unlock Folio. You can try again.'));
          }}>
          <Text style={{ color: 'white' }}>{state === 'error' ? 'Retry' : busy ? 'Checking…' : 'Unlock Folio'}</Text>
        </Pressable>
      </View>
    </Modal>}
  </LockContext.Provider>;
}
