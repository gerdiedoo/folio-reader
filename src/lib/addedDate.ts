// Earlier Folio versions embedded the creation timestamp in imported-book and highlight IDs.
export function recordedAddedAt(value: string | undefined, id: string): string | undefined {
  if (value && Number.isFinite(Date.parse(value))) return value;
  const legacy = /^(?:epub|hl)-(\d{13})-[a-z0-9]+$/.exec(id);
  if (legacy) return new Date(Number(legacy[1])).toISOString();
}

export function formatAddedDate(value: string | undefined, id: string): string {
  const recorded = recordedAddedAt(value, id);
  if (!recorded) return 'Unknown';
  // Date-only backups describe a calendar day in the reader's locale.
  const local = /^\d{4}-\d{2}-\d{2}$/.test(recorded) ? recorded + 'T00:00:00' : recorded;
  return new Date(local).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}
