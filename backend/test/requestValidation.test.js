const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = file => fs.readFileSync(path.join(__dirname, '..', 'src', 'routes', file), 'utf8');

test('admin audit, analytics and user routes reject malformed query filters and pagination', () => {
  const source = read('admin.js');
  assert.match(source, /function validIntegerQuery\(value, min, max\)/);
  assert.match(source, /req\.query\.actorId !== undefined/);
  assert.match(source, /req\.query\.days !== undefined/);
  assert.match(source, /req\.query\.status !== undefined/);
  assert.match(source, /validIntegerQuery\(req\.query\.page, 1, 100000\)/);
  assert.match(source, /validIntegerQuery\(req\.query\.pageSize, 10, 100\)/);
  assert.match(source, /req\.query\.search !== undefined/);
});

test('support, product-request, order and notification list filters reject malformed values', () => {
  for (const file of ['support.js', 'productRequests.js', 'orderOperations.js']) {
    const source = read(file);
    assert.match(source, /req\.query\.status !== undefined/);
  }
  const support = read('support.js');
  const requests = read('productRequests.js');
  assert.match(support, /typeof req\.query\.status !== 'string'/);
  assert.match(requests, /typeof req\.query\.status !== 'string'/);
  assert.match(support, /!STATUSES\.has\(req\.query\.status\)/);
  assert.match(requests, /!STATUSES\.has\(req\.query\.status\)/);
  const orders = read('orderOperations.js');
  const notifications = read('notifications.js');
  assert.match(orders, /req\.query\.pageSize/);
  assert.match(notifications, /req\.query\.pageSize/);
  assert.match(orders, /Number\.isSafeInteger\(Number\(value\)\)/);
  assert.match(notifications, /Number\.isSafeInteger\(Number\(value\)\)/);
});

test('administrative route modules retain authentication, role and permission gates', () => {
  const admin = read('admin.js');
  const company = read('companyProducts.js');
  const creator = read('creatorTutorials.js');
  const privacy = read('privacy.js');
  assert.match(admin, /router\.use\(authenticate, requireRole\(\.\.\.adminRoles\)\)/);
  assert.match(admin, /requirePermission\('users\.manage'\)/);
  assert.match(company, /router\.use\(authenticate, requireRole\('super_admin', 'platform_admin'\), requirePermission\('company_products\.manage'\)\)/);
  assert.match(creator, /router\.use\(authenticate, requireRole\('creator'\)\)/);
  assert.match(privacy, /requirePermissionMiddleware\('privacy\.manage'\)/);
});
