const assert = require('node:assert/strict');
const { test } = require('node:test');
const Sentry = require('@sentry/node');

test('skips both Fly probes and preserves tracing for normal requests', t => {
  const init = t.mock.method(Sentry, 'init', () => {});
  require('../build/instrument');
  const { tracesSampler } = init.mock.calls[0].arguments[0];
  const sample = (name, host, parent) => tracesSampler({
    name,
    attributes: { 'net.host.name': host },
    inheritOrSampleWith: fallback => parent ?? fallback,
  });

  assert.equal(sample('GET /healthcheck', 'example.org', 1), 0);
  assert.equal(sample('GET /', '172.19.6.90'), 0);
  assert.equal(sample('GET /', 'example.org'), 1);
  assert.equal(sample('GET /dash', 'example.org', 0), 0);
});
