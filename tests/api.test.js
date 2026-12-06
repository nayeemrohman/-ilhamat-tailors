const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

function mockResponse() {
  return {
    headers: {},
    statusCode: 200,
    payload: null,
    setHeader(name, value) { this.headers[name] = value; },
    status(code) { this.statusCode = code; return this; },
    json(payload) { this.payload = payload; return this; }
  };
}

function withOwnerFetch(callback) {
  const originalFetch = global.fetch;
  global.fetch = async (url, options = {}) => {
    const address = String(url);
    if (address.endsWith('/auth/v1/user')) {
      return { ok: true, status: 200, json: async () => ({ id: 'owner-user-id' }) };
    }
    if (address.includes('/rest/v1/profiles?')) {
      return { ok: true, status: 200, json: async () => ([{ id: 'owner-user-id', shop_id: 'owner-shop-id', status: 'active', role: 'owner' }]) };
    }
    return callback(address, options);
  };
  return () => { global.fetch = originalFetch; };
}

test('public config exposes only Supabase URL and publishable key', async () => {
  const old = { ...process.env };
  process.env.SUPABASE_URL = 'https://unit-test.supabase.co';
  process.env.SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_test';
  process.env.SUPABASE_SECRET_KEY = 'sb_secret_never_return_this';
  process.env.CLOUDINARY_API_SECRET = 'cloudinary-secret-never-return-this';
  try {
    const handler = require('../api/config');
    const res = mockResponse();
    await handler({ method: 'GET' }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.payload.supabaseUrl, 'https://unit-test.supabase.co');
    assert.equal(res.payload.supabasePublishableKey, 'sb_publishable_test');
    assert.equal(JSON.stringify(res.payload).includes('sb_secret_never_return_this'), false);
    assert.equal(JSON.stringify(res.payload).includes('cloudinary-secret-never-return-this'), false);
    assert.equal(res.headers['Cache-Control'], 'no-store, max-age=0');
  } finally {
    process.env = old;
  }
});

test('Cloudinary signer rejects unauthenticated requests', async () => {
  const old = { ...process.env };
  process.env.SUPABASE_URL = 'https://unit-test.supabase.co';
  process.env.SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_test';
  try {
    const handler = require('../api/cloudinary-sign');
    const res = mockResponse();
    await handler({ method: 'POST', headers: { host: 'example.test' } }, res);
    assert.equal(res.statusCode, 401);
    assert.match(res.payload.error, /authenticated/i);
  } finally {
    process.env = old;
  }
});

test('Cloudinary signer signs the exact sorted folder and timestamp parameters', async () => {
  const old = { ...process.env };
  process.env.SUPABASE_URL = 'https://unit-test.supabase.co';
  process.env.SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_test';
  process.env.CLOUDINARY_CLOUD_NAME = 'testcloud';
  process.env.CLOUDINARY_API_KEY = '123456789';
  process.env.CLOUDINARY_API_SECRET = 'secret-value-with-space-trimmed   ';
  process.env.CLOUDINARY_UPLOAD_FOLDER = 'ilhamat-tailors';
  const restoreFetch = withOwnerFetch(async () => { throw new Error('Unexpected fetch'); });
  try {
    const handler = require('../api/cloudinary-sign');
    const res = mockResponse();
    await handler({ method: 'POST', headers: { host: 'app.test', origin: 'https://app.test', authorization: 'Bearer test-token' } }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.payload.folder, 'ilhamat-tailors/customers');
    assert.equal(res.payload.cloudName, 'testcloud');
    assert.equal(res.payload.apiKey, '123456789');
    const stringToSign = `folder=${res.payload.folder}&timestamp=${res.payload.timestamp}secret-value-with-space-trimmed`;
    const expected = crypto.createHash('sha1').update(stringToSign).digest('hex');
    assert.equal(res.payload.signature, expected);
    assert.equal(JSON.stringify(res.payload).includes('secret-value-with-space-trimmed'), false);
  } finally {
    restoreFetch();
    process.env = old;
  }
});

test('Cloudinary credential check uses Basic Auth but never returns credentials', async () => {
  const old = { ...process.env };
  process.env.SUPABASE_URL = 'https://unit-test.supabase.co';
  process.env.SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_test';
  process.env.CLOUDINARY_CLOUD_NAME = 'testcloud';
  process.env.CLOUDINARY_API_KEY = 'test-api-key';
  process.env.CLOUDINARY_API_SECRET = 'test-api-secret';
  let sawBasicAuth = false;
  const restoreFetch = withOwnerFetch(async (url, options) => {
    assert.match(url, /\/resources\/image\?max_results=1$/);
    sawBasicAuth = options.headers.Authorization === `Basic ${Buffer.from('test-api-key:test-api-secret').toString('base64')}`;
    return { ok: true, status: 200, json: async () => ({ resources: [] }) };
  });
  try {
    const handler = require('../api/cloudinary-check');
    const res = mockResponse();
    await handler({ method: 'POST', headers: { host: 'app.test', origin: 'https://app.test', authorization: 'Bearer test-token' } }, res);
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.payload, { verified: true });
    assert.equal(sawBasicAuth, true);
    assert.equal(JSON.stringify(res.payload).includes('test-api-secret'), false);
  } finally {
    restoreFetch();
    process.env = old;
  }
});

test('Cloudinary credential mismatch is reported without disclosing the supplied key pair', async () => {
  const old = { ...process.env };
  process.env.SUPABASE_URL = 'https://unit-test.supabase.co';
  process.env.SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_test';
  process.env.CLOUDINARY_CLOUD_NAME = 'testcloud';
  process.env.CLOUDINARY_API_KEY = 'wrong-key';
  process.env.CLOUDINARY_API_SECRET = 'wrong-secret';
  const restoreFetch = withOwnerFetch(async () => ({ ok: false, status: 401, json: async () => ({ error: 'unauthorized' }) }));
  try {
    const handler = require('../api/cloudinary-check');
    const res = mockResponse();
    await handler({ method: 'POST', headers: { host: 'app.test', origin: 'https://app.test', authorization: 'Bearer test-token' } }, res);
    assert.equal(res.statusCode, 422);
    assert.match(res.payload.error, /একই API Key entry/);
    assert.equal(JSON.stringify(res.payload).includes('wrong-secret'), false);
  } finally {
    restoreFetch();
    process.env = old;
  }
});
