const assert = require('node:assert/strict');
const { test, after } = require('node:test');
const { mkdtempSync, rmSync, readFileSync, readdirSync } = require('node:fs');
const { DatabaseSync } = require('node:sqlite');
const { renderFile } = require('ejs');

const dir = mkdtempSync('/tmp/redirector-dashboard-');
process.env.DATABASE_URL = `file:${dir}/test.db`;
const { prisma } = require('../build/db');
const { getFilters, getDashboard, ranges, groups } = require('../build/dashboard');
after(async () => {
  await prisma.$disconnect();
  rmSync(dir, { recursive: true, force: true });
});

const created = new Date('2024-02-28T22:00:00Z');
const now = new Date('2024-03-05T16:00:00Z');
const filters = query => getFilters(query, created, now);

test('defaults to 30 UTC days including today and supports all time', () => {
  assert.equal(filters({}).group, 'day');
  assert.equal(filters({}).from, '2024-02-05');
  assert.equal(filters({}).to, '2024-03-05');
  assert.equal(filters({ range: '7d' }).from, '2024-02-28');
  assert.equal(filters({ range: 'all' }).from, '2024-02-28');
});

test('rejects unsupported filters, impossible dates, reversed ranges and future dates', () => {
  assert.equal(filters({ group: 'year' }), null);
  assert.equal(filters({ range: 'bad' }), null);
  const custom = { range: 'custom', to: '2024-03-01' };
  for (const from of [undefined, '2024-02-30', '2024-03-02', '2024-2-2']) {
    assert.equal(filters({ ...custom, from }), null);
  }
  assert.equal(filters({ ...custom, from: custom.to, to: '2024-03-06' }), null);
});

test('counts only this link, fills gaps and clips calendar groups to the date range', async () => {
  const db = new DatabaseSync(`${dir}/test.db`);
  for (const folder of readdirSync('prisma/migrations').sort()) {
    if (/^\d/.test(folder)) db.exec(readFileSync(`prisma/migrations/${folder}/migration.sql`, 'utf8'));
  }
  db.close();
  for (const host of ['one', 'two']) {
    await prisma.shortLink.create({ data: { linkId: host, host, redirectUrl: 'https://example.com', createdAt: created } });
  }
  const timestamps = [
    '2024-02-28T23:59:59.999Z',
    '2024-02-29T00:00:00Z',
    '2024-03-03T23:59:59.999Z',
    '2024-03-04T00:00:00Z',
    '2024-03-04T23:59:59.999Z',
    '2024-03-05T00:00:00Z',
  ];
  await prisma.hit.createMany({ data: [
    ...timestamps.map(time => ({ linkId: 'one', rawHeaders: '{}', createdAt: new Date(time) })),
    { linkId: 'two', rawHeaders: '{}', createdAt: new Date(timestamps[1]) },
  ] });
  const custom = { range: 'custom', from: '2024-02-29', to: '2024-03-04' };
  const stats = await getDashboard('one', filters(custom));
  assert.deepEqual(stats.buckets.map(b => b.visits), [1, 0, 0, 1, 2]);
  assert.equal(stats.total, 4);
  assert.equal(stats.average, 0.8);
  assert.equal(stats.previous, 1);
  assert.equal(stats.peakDate, '2024-03-04');
  assert.equal(stats.peak, 2);
  const weekly = await getDashboard('one', filters({ ...custom, group: 'week' }));
  assert.deepEqual(weekly.buckets, [
    { from: '2024-02-29', to: '2024-03-03', visits: 2 },
    { from: '2024-03-04', to: '2024-03-04', visits: 2 },
  ]);
  const monthly = await getDashboard('one', filters({ ...custom, group: 'month' }));
  assert.deepEqual(monthly.buckets, [
    { from: '2024-02-29', to: '2024-02-29', visits: 1 },
    { from: '2024-03-01', to: '2024-03-04', visits: 3 },
  ]);
});

test('renders an empty single day and preserves custom dates in links', async () => {
  const range = filters({ range: 'custom', from: '2024-02-29', to: '2024-02-29' });
  const stats = await getDashboard(undefined, range);
  assert.equal(stats.average, 0);
  assert.equal(stats.buckets.length, 1);
  const html = await renderFile('app/pages/dashboard.ejs', {
    filters: range, ranges, groups, host: 'empty.example', ...stats,
  });
  assert.match(html, /No visits in this timeframe/);
  assert.match(html, /group=month&amp;from=2024-02-29&amp;to=2024-02-29/);
  assert.doesNotMatch(html, /NaN|Infinity/);
});
