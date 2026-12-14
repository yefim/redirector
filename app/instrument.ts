import { isIP } from 'node:net';
import * as Sentry from '@sentry/node';

Sentry.init({
  dsn: 'https://051c550e13b724ba3af9f738b8d3190d@o4506380711952384.ingest.sentry.io/4506380712148992',
  tracesSampler({ name, attributes, inheritOrSampleWith }) {
    // Fly also probes / using the machine's IP as the Host.
    const host = attributes?.['net.host.name'];
    if (
      name === 'GET /healthcheck' ||
      (name === 'GET /' && typeof host === 'string' && isIP(host))
    ) {
      return 0;
    }
    return inheritOrSampleWith(1);
  },
});
