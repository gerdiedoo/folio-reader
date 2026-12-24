const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadTypeScript } = require('./loadTypeScript.cjs');
const { readingDay, addReadingMinutes } = loadTypeScript('./src/lib/readingClock.ts');
const { planBackup, selectBackupBooks } = loadTypeScript('./src/lib/backupPlan.ts');
const { verifyRepair } = loadTypeScript('./src/lib/bookRepair.ts');

test('reading streak counts each local day once, survives restart and breaks after a missed day', () => {
  let goal = { streakDays: 0, minutesReadToday: 0 };
  goal = addReadingMinutes(goal, '2026-03-07', 1);
  goal = addReadingMinutes(JSON.parse(JSON.stringify(goal)), '2026-03-07', 3);
  assert.equal(goal.streakDays, 1); assert.equal(goal.minutesReadToday, 4);
  goal = readingDay(goal, '2026-03-08');
  assert.equal(goal.minutesReadToday, 0); assert.equal(goal.streakDays, 1);
  goal = addReadingMinutes(goal, '2026-03-08', 1); assert.equal(goal.streakDays, 2);
  assert.equal(readingDay(goal, '2026-03-10').streakDays, 0);
  assert.equal(addReadingMinutes(goal, '2026-03-10', 1).streakDays, 1);
});

test('large originals are identified before export and batches isolate saved work', () => {
  const books = [{id:'a',pages:200,artwork:20,original:50*1048576}, {id:'b',pages:0,artwork:0,original:0}];
  const plan = planBackup(books,true,new Set());
  assert.equal(plan.blocked,true); assert.equal(plan.large[0].id,'a'); assert.equal(plan.unavailable[0].id,'b');
  assert.equal(planBackup(books,false,new Set()).blocked,false);
  const items = books.map(book => ({bookId:book.id}));
  const snapshot = {books,highlights:items,lexicon:items,bookmarks:items};
  const batch = selectBackupBooks(snapshot,['b']);
  assert.deepEqual(batch.books,[books[1]]);
  for (const key of ['highlights','lexicon','bookmarks']) assert.deepEqual(batch[key],[items[1]]);
  assert.throws(() => selectBackupBooks(snapshot,['deleted']));
});

test('repair rejects different editions, renumbered passages and lost anchors', () => {
  const id = 'a'.repeat(64), book = { documentFingerprint:id,totalPages:1 };
  const pages = [{pageNumber:1,source:{edition:id}}];
  verifyRepair(book,book,pages);
  assert.throws(() => verifyRepair(book,{documentFingerprint:'b'.repeat(64)},pages), /different edition/);
  assert.throws(() => verifyRepair(book,book,[]), /numbering/);
  assert.throws(() => verifyRepair({...book,readingPosition:{anchor:{edition:id}}},book,pages), /passage/);
});
