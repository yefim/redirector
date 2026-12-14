import './instrument';
import express from 'express';
import { resolve } from 'node:path';
import { getClientIp } from './client-ip';
import { prisma } from './db';
import { getDashboard, getFilters, groups, ranges } from './dashboard';
import * as Sentry from '@sentry/node';

const app = express();
const port = process.env.PORT || 3333;

app.set('views', resolve('app/pages'));
app.set('view engine', 'ejs');

app.use(express.urlencoded({ extended: false }));

app.get('/healthcheck', async (_req, res) => {
  console.log('Healthcheck hit.');
  // Make sure we can hit DB.
  await prisma.shortLink.findFirst();
  res.status(200).send('OK');
});

app.get('/', async (req, res) => {
  const link = await prisma.shortLink.findUnique({
    where: {
      host: req.hostname,
    },
  });

  if (link) {
    await prisma.hit.create({
      data: {
        userAgent: req.headers['user-agent'] || null,
        ipAddr: getClientIp(req),
        referer: req.headers['referer'] || null,
        rawHeaders: JSON.stringify(req.headers),
        linkId: link.linkId,
      },
    });

    res.redirect(302, link.redirectUrl);
  } else {
    res.status(200).send(`link does not exist for ${req.hostname}`);
  }
});

app.get('/count', async (req, res) => {
  const hitCount = await prisma.hit.count({
    where: {
      shortLink: { host: req.hostname },
    },
  });

  if (hitCount > 0) {
    res.send('' + hitCount);
  } else {
    res.status(404).send('Not found');
  }
});

app.get('/last/:count', async (req, res) => {
  let count = parseInt(req.params.count, 10);
  count = isNaN(count) ? 10 : count;

  const hits = await prisma.hit.findMany({
    select: {
      userAgent: true,
      ipAddr: true,
      referer: true,
      createdAt: true,
    },
    where: {
      shortLink: { host: req.hostname },
    },
    take: count,
    orderBy: { createdAt: 'desc' },
  });

  res.send(hits);
});

app.get('/dash/chart.js', (_req, res) => {
  res.sendFile(resolve('node_modules/chart.js/dist/chart.umd.min.js'));
});

app.use('/dash/assets', express.static(resolve('app/pages/dashboard')));

app.get('/dash', async (req, res) => {
  const host = req.hostname;
  const link = await prisma.shortLink.findUnique({
    where: { host },
    select: { linkId: true, createdAt: true },
  });
  const now = new Date();
  const filters = getFilters(req.query, link?.createdAt ?? now, now);
  if (!filters) {
    return res.status(400).send('Invalid timeframe or grouping. <a href="/dash">Reset filters</a>');
  }
  const stats = await getDashboard(link?.linkId, filters);
  if (req.query.download === 'csv') {
    const rows = stats.buckets.map(b => [b.from, b.to, b.visits].join(','));
    res.attachment(`visits-${filters.from}-${filters.to}-by-${filters.group}.csv`);
    return res.send(['Start date (UTC),End date (UTC),Visits', ...rows].join('\r\n'));
  }
  res.render('dashboard', { host, filters, groups, ranges, ...stats });
});

app.get('/edit.css', (_req, res) => {
  res.sendFile(resolve('app/pages/edit.css'));
});

app.get('/edit', async (req, res) => {
  const link = await prisma.shortLink.findUnique({
    where: {
      host: req.hostname,
    },
  });

  const hitCount = link
    ? await prisma.hit.count({
      where: {
        linkId: link.linkId,
      },
    })
    : 0;

  res.render('edit', { redirectUrl: link?.redirectUrl || '', hitCount });
});

app.post('/edit', async (req, res) => {
  const hostname = req.hostname;
  const { redirectUrl, password } = req.body || {};

  if (redirectUrl && password === process.env.EDIT_PASSWORD) {
    const link = await prisma.shortLink.upsert({
      where: {
        host: hostname,
      },
      update: { redirectUrl },
      create: {
        host: hostname,
        redirectUrl,
      },
    });

    res.redirect(link.redirectUrl);
  } else {
    res.send('wrong password');
  }
});

Sentry.setupExpressErrorHandler(app);

app.listen(port, () => {
  console.log(`Server listening on ${port}`);
});
