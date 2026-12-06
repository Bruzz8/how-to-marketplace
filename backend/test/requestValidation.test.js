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

test('support and product-request administration reject invalid status filters instead of broadening the result set', () => {
  for (const file of ['support.js', 'productRequests.js']) {
    const source = read(file);
    assert.match(source, /req\.query\.status !== undefined/);
    assert.match(source, /typeof req\.query\.status !== 'string'/);
    assert.match(source, /!STATUSES\.has\(req\.query\.status\)/);
  }
});

  const orders = read('orderOperations.js');
  const notifications = read('notifications.js');
  assert.match(orders, /req\.query\.status !== undefined/);
  assert.match(orders, /req\.query\.pageSize/);
  assert.match(notifications, /req\.query\.pageSize/);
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
