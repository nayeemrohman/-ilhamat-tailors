const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (name) => fs.readFileSync(path.join(root, name), 'utf8');

test('the four main source files and final logo are included', () => {
  for (const name of ['index.html', 'customer.html', 'style.css', 'script.js', 'logo.svg']) {
    assert.equal(fs.existsSync(path.join(root, name)), true, `${name} should exist`);
  }
});

test('runtime source contains no Firebase or old product integration references', () => {
  const runtimeFiles = [
    'index.html', 'customer.html', 'script.js', 'style.css',
    'api/config.js', 'api/cloudinary-sign.js', 'api/cloudinary-check.js', 'lib/verify-owner.js'
  ];
  for (const name of runtimeFiles) {
    const content = read(name);
    assert.doesNotMatch(content, /firebase|firestore|firebaseapp|firebasestorage|zeen\s+tailors|stitchflow/i, `${name} should use the new backend only`);
  }
});

test('all literal DOM IDs referenced by script.js exist in the supplied pages', () => {
  const html = read('index.html') + '\n' + read('customer.html');
  const js = read('script.js');
  const ids = new Set([...html.matchAll(/\bid=["']([^"']+)["']/g)].map(match => match[1]));
  const refs = new Set([...js.matchAll(/\$\('([^']+)'\)/g)].map(match => match[1]));
  const missing = [...refs].filter(id => !ids.has(id));
  assert.deepEqual(missing, []);
});

test('Supabase and Cloudinary server routes are included and secret variables stay server-side', () => {
  const config = read('api/config.js');
  const cloudinary = read('api/cloudinary-sign.js');
  assert.match(config, /SUPABASE_PUBLISHABLE_KEY/);
  assert.doesNotMatch(config, /SUPABASE_SECRET_KEY|CLOUDINARY_API_SECRET/);
  assert.match(cloudinary, /CLOUDINARY_API_SECRET/);
  assert.match(cloudinary, /verifyOwner/);
  assert.match(cloudinary, /createHash\('sha1'\)/);
  assert.match(read('api/cloudinary-check.js'), /Authorization: `Basic/);
  assert.match(read('lib/verify-owner.js'), /role !== 'owner'/);
});

test('public sign-up and staff management are removed from the app', () => {
  for (const name of ['index.html', 'customer.html', 'script.js']) {
    const content = read(name);
    assert.doesNotMatch(content, /signupForm|showSignup|auth\.signUp|authSignup|staffManagementCard|inviteStaffForm|\/api\/staff|অ্যাকাউন্ট তৈরি করুন/i, `${name} must remain login-only`);
  }
  assert.equal(fs.existsSync(path.join(root, 'api/staff.js')), false, 'staff API must not be deployed');
});

test('browser session is restricted to an active Owner profile', () => {
  const js = read('script.js');
  assert.match(js, /currentProfile\.role !== 'owner'/);
  assert.match(read('api/cloudinary-sign.js'), /verifyOwner/);
  assert.match(read('lib/verify-owner.js'), /profile\.role !== 'owner'/);
});


test('a branded boot screen replaces the Login flash while a persisted session restores', () => {
  for (const name of ['index.html','customer.html']) {
    const html = read(name);
    assert.match(html, /id="bootScreen"/);
    assert.match(html, /id="authGate" class="auth-screen hidden"/);
  }
  const js = read('script.js');
  assert.match(js, /showBootScreen\(\)/);
  assert.match(js, /auth\.getSession\(\)/);
  assert.match(js, /event === 'TOKEN_REFRESHED'/);
});

test('Index tab navigation is in-page and Customer section is embedded in the app shell', () => {
  const html = read('index.html');
  assert.match(html, /id="customerSection" class="app-view hidden"/);
  assert.match(html, /href="#customers" data-view="customers"/);
  const js = read('script.js');
  assert.match(js, /function showCustomerView/);
  assert.match(js, /function routeFromLocation/);
  assert.match(js, /hashchange', routeFromLocation/);
});

test('Customer photos use a click-to-select rounded-square picker and auto upload', () => {
  const html = read('customer.html');
  assert.match(html, /class="photo-picker" for="customerPhotoFile"/);
  assert.doesNotMatch(html, /id="uploadPhotoBtn"/);
  const js = read('script.js');
  assert.match(js, /photoUploadPromise = uploadStagedPhoto\(\)/);
  assert.match(js, /ছবি নির্বাচন করুন/);
});

test('garment and measurement dropdowns are managed from Settings', () => {
  const html = read('index.html');
  assert.match(html, /id="garmentOptionForm"/);
  assert.match(html, /id="measurementOptionForm"/);
  const js = read('script.js');
  assert.match(js, /from\('shop_field_options'\)/);
  assert.match(js, /buildOptionSelect\('garment'/);
  assert.match(js, /buildOptionSelect\('measurement'/);
  assert.match(read('README.md'), /SQL schema.*not included|database schema.*not included/i);
});

test('both entry pages share SPA sections and do not require full-page tab navigation', () => {
  for (const name of ['index.html', 'customer.html']) {
    const html = read(name);
    assert.match(html, /id="dashboardSection"/);
    assert.match(html, /id="customerSection"/);
    assert.match(html, /href="#settings" data-view="settings"/);
    assert.match(html, /href="#customers" data-view="customers"/);
  }
  const js = read('script.js');
  assert.match(js, /history\.replaceState\(null, '', `#\$\{view\}`\)/);
  assert.match(js, /function showCustomerView/);
});

test('admin login forms are closed correctly and password visibility toggle is available', () => {
  for (const name of ['index.html', 'customer.html']) {
    const html = read(name);
    assert.match(html, /<form id="loginForm"[\s\S]*?<button id="loginSubmitBtn"[\s\S]*?<\/button>\s*<\/form>\s*<div id="authMessage"/);
    assert.match(html, /id="togglePassword" class="password-toggle" type="button"/);
    assert.match(html, /id="passwordToggleIcon"/);
  }
  const js = read('script.js');
  assert.match(js, /auth\.signInWithPassword/);
  assert.match(js, /friendlyAuthError/);
  assert.match(js, /loginForm\.dataset\.submitting/);
  assert.match(js, /passwordInput\.type = shouldShow \? 'text' : 'password'/);
});

test('release branding is Ilhamat and documents the not-yet-included order workflow', () => {
  for (const name of ['index.html','customer.html','script.js','api/cloudinary-sign.js','lib/verify-owner.js']) {
    const content = read(name);
    assert.doesNotMatch(content, /Dhaka Fashion|dhaka-fashion|DhakaFashionDB/i, `${name} should not retain the previous business brand`);
  }
  assert.match(read('README.md'), /Order Management.*not included|order management.*not included/i);
});
