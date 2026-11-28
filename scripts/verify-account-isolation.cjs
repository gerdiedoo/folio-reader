/** Run on a trusted machine with two short-lived test-user sessions. Never print credentials. */
const { createClient } = require('@supabase/supabase-js');
const { randomUUID } = require('node:crypto');
async function verify() {
  const url = process.env.FOLIO_VERIFY_URL, key = process.env.FOLIO_VERIFY_KEY;
  const tokens = [process.env.FOLIO_VERIFY_ACCESS_A, process.env.FOLIO_VERIFY_ACCESS_B];
  if (!url || !key || tokens.some(token => !token)) throw Error('Configure FOLIO_VERIFY_URL, FOLIO_VERIFY_KEY and two FOLIO_VERIFY_ACCESS_A/B test-user access tokens in your local environment.');
  let role; try { role = JSON.parse(Buffer.from(key.split('.')[1], 'base64url')).role; } catch {}
  if (new URL(url).protocol !== 'https:' || new URL(url).username || new URL(url).password || key.startsWith('sb_secret_') || role === 'service_role') throw Error('Use an HTTPS project URL and a public client key.');
  const client = token => createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }, ...(token ? { global: { headers: { Authorization: `Bearer ${token}` } } } : {}) });
  const [a,b] = tokens.map(client), anonymous = client();
  const identities = await Promise.all(tokens.map((token, index) => [a,b][index].auth.getUser(token)));
  if (identities.some(result => result.error || !result.data.user) || identities[0].data.user.id === identities[1].data.user.id) throw Error('Two distinct, authenticated test accounts are required.');
  const owner = identities[0].data.user.id, id = `verification-${randomUUID()}`, mutation = randomUUID();
  const payload = { id, title: 'Folio synthetic account verification', author: 'Folio verification', coverUrl: '', currentPage: 1, totalPages: 1, progressPercent: 0, currentChapter: '', minutesLeft: 0, lastOpened: '', coverAlt: '' };
  const write = (who, revision, value, token = randomUUID(), requestedOwner = owner) => who.rpc('folio_write_record', { p_owner: requestedOwner, p_kind: 'book', p_id: id, p_payload: value, p_expected_revision: revision, p_mutation_id: token });
  let revision = 0, deleted = false;
  const expect = (condition, message) => { if (!condition) throw Error(message); };
  const results = [];
  try {
    const created = await write(a,0,payload,mutation);
    expect(!created.error && created.data?.accepted && created.data.record.revision === 1,'Revision-sync migration or authenticated write could not be confirmed.'); revision = 1; results.push('authenticated-write');
    for (const [label,who] of [['other-account',b],['anonymous',anonymous]]) {
      const result = await who.from('folio_records').select('id').eq('user_id',owner).eq('id',id);
      expect(result.error || Array.isArray(result.data) && result.data.length === 0, `${label} could read another account’s synthetic record.`); results.push(`${label}-read-denied`);
    }
    const forged = await write(b,1,payload,randomUUID(),owner); expect(Boolean(forged.error),'Another account could forge record ownership.'); results.push('forged-owner-denied');
    const duplicate = await write(a,0,payload,mutation); expect(!duplicate.error && duplicate.data?.accepted && duplicate.data.record.revision === 1,'Retry identity changed a revision.'); results.push('idempotent-retry');
    const conflict = await write(a,0,{...payload,title:'Stale synthetic edit'}); expect(!conflict.error && conflict.data?.accepted === false && conflict.data.record.revision === 1,'A stale edit bypassed revision review.'); results.push('stale-write-conflict');
    const removed = await write(a,1,null); expect(!removed.error && removed.data?.accepted && removed.data.record.payload === null,'Deletion tombstone could not be confirmed.'); revision = removed.data.record.revision; deleted = true; results.push('durable-deletion');
    const stale = await write(a,1,payload); expect(!stale.error && stale.data?.accepted === false && stale.data.record.payload === null,'A stale write resurrected the removed record.'); results.push('stale-resurrection-denied');
    console.log(JSON.stringify({ passed:true, checks:results, scope:'Synthetic records only; browser OAuth and two-device offline interaction still require the device checklist.' },null,2));
  } finally {
    if (revision && !deleted) { const cleanup = await write(a,revision,null); if (cleanup.error || !cleanup.data?.accepted) console.error('Synthetic verification record needs removal from the test account.'); }
  }
}
verify().catch(error => { console.error(error.message); process.exitCode = 1; });
