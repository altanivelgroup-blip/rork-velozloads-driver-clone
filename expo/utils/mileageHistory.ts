export type MileageMonth = {
  year: number;
  month: number;
  miles: number;
  loads: number;
  missingMiles: number;
};

function timestamp(value: unknown): number {
  if (typeof value === 'number') return value;
  if (typeof value === 'string') return Date.parse(value);
  if (value instanceof Date) return value.getTime();
  const firestoreTime = value as { toMillis?: () => number } | null;
  return firestoreTime?.toMillis?.() ?? NaN;
}

export function summarizeMileage(
  rows: readonly Record<string, unknown>[],
  readMiles: (row: Record<string, unknown>) => number | undefined,
  now = new Date(),
) {
  const months = new Map<string, MileageMonth>();
  let missingDates = 0;
  for (const row of rows) {
    const status = row.operationalLifecycle ?? row.operationalStatus ?? row.status ?? row.currentState ?? row.freightStatus ?? row.loadState;
    if (typeof status !== 'string' || !['delivered', 'completed'].includes(status.trim().toLowerCase())) continue;
    const date = [
      row.deliveredAt, row.deliveredAtIso, row.deliveredTs, row.deliveryCompletedAt,
      row.actualDeliveryAt, row.podAt, row.completedAt, row.completedAtIso,
    ].map(timestamp).find((time) => Number.isFinite(time) && time > 0 && time <= now.getTime());
    if (date === undefined) {
      missingDates++;
      continue;
    }

    const delivered = new Date(date);
    const year = delivered.getFullYear();
    const month = delivered.getMonth();
    const key = `${year}-${month}`;
    const total = months.get(key) ?? { year, month, miles: 0, loads: 0, missingMiles: 0 };
    const miles = readMiles(row);
    total.loads++;
    if (miles === undefined) total.missingMiles++;
    else total.miles += miles;
    months.set(key, total);
  }
  return { months: Array.from(months.values()), missingDates };
}
