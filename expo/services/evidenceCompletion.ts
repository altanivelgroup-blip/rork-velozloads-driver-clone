/** Only these completion counters belong on the Firestore evidence case. */
export function evidenceCaseCounts(summary: Record<string, unknown>): {
  photoCount?: number;
  damageCount?: number;
} {
  const counts: { photoCount?: number; damageCount?: number } = {};
  for (const key of ['photoCount', 'damageCount'] as const) {
    const value = summary[key];
    if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) {
      counts[key] = value;
    }
  }
  return counts;
}
