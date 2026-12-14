import { prisma } from './db';

const day = 86_400_000;
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const midnight = (date: Date) => Date.parse(iso(date.getTime()));

export const ranges = [
  ['7d', 'Last 7 days', 7],
  ['30d', 'Last 30 days', 30],
  ['90d', 'Last 90 days', 90],
  ['365d', 'Last 365 days', 365],
  ['all', 'All time', 0],
] as const;

export const groups = ['day', 'week', 'month'] as const;
type Group = (typeof groups)[number];

function parseDate(value: unknown) {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(value)) return NaN;
  const ms = Date.parse(value);
  return Number.isFinite(ms) && iso(ms) === value ? ms : NaN;
}

export function getFilters(
  query: Record<string, unknown>,
  createdAt: Date,
  now: Date
) {
  const today = midnight(now);
  const range = query.range ?? '30d';
  const group = groups.find((g) => g === (query.group ?? 'day'));
  if (!group) return null;

  let start, end, label;
  if (range === 'custom') {
    start = parseDate(query.from);
    end = parseDate(query.to);
    if (!(start >= 0 && start <= end && end <= today)) return null;
    label = 'Custom range';
  } else {
    const preset = ranges.find(([key]) => key === range);
    if (!preset) return null;
    label = preset[1];
    start = preset[2]
      ? today - (preset[2] - 1) * day
      : Math.min(midnight(createdAt), today);
    end = today;
  }
  return {
    range,
    label,
    group,
    start,
    end,
    from: iso(start),
    to: iso(end),
    today: iso(today),
  };
}

type Filters = NonNullable<ReturnType<typeof getFilters>>;
type Bucket = { from: string; to: string; visits: number };

export function groupVisits(
  start: number,
  end: number,
  group: Group,
  counts: Map<string, number>
) {
  const buckets: Bucket[] = [];
  let current;
  for (let ms = start; ms <= end; ms += day) {
    const date = new Date(ms);
    const key = iso(ms);
    // Include partial calendar weeks (Monday–Sunday) and months at both edges.
    if (
      !current ||
      group === 'day' ||
      (group === 'week' ? date.getUTCDay() === 1 : date.getUTCDate() === 1)
    ) {
      current = { from: key, to: key, visits: 0 };
      buckets.push(current);
    }
    current.to = key;
    current.visits += counts.get(key) ?? 0;
  }
  return buckets;
}

export async function getDashboard(
  linkId: string | undefined,
  filters: Filters
) {
  const { start, end, range, group } = filters;
  const until = end + day;
  const days = (until - start) / day;
  const since = range === 'all' ? start : start - days * day;
  // Hit.createdAt is stored as Unix milliseconds. Keep individual hits in SQLite.
  const rows = linkId
    ? await prisma.$queryRaw<{ date: string; visits: bigint }[]>`
        SELECT date("createdAt" / 1000, 'unixepoch') AS date, COUNT(*) AS visits
        FROM "Hit"
        WHERE "linkId" = ${linkId}
          AND "createdAt" >= ${since} AND "createdAt" < ${until}
        GROUP BY date ORDER BY date
      `
    : [];

  const counts = new Map<string, number>();
  let total = 0,
    previous = 0,
    peak = 0,
    peakDate = '';
  for (const row of rows) {
    const count = Number(row.visits);
    if (row.date < filters.from) {
      previous += count;
      continue;
    }
    counts.set(row.date, count);
    total += count;
    if (count > peak) {
      peak = count;
      peakDate = row.date;
    }
  }
  return {
    buckets: groupVisits(start, end, group, counts),
    total,
    previous,
    days,
    average: total / days,
    peak,
    peakDate,
  };
}
