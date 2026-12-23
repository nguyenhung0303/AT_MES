// Run against a disposable repository. No real cards, user accounts or keys.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { randomBytes } = require('node:crypto');
const { URI } = require('otpauth');
const { Test } = require('@nestjs/testing');
const { APP_GUARD } = require('@nestjs/core');
const { ConfigModule, ConfigService } = require('@nestjs/config');
const { JwtService } = require('@nestjs/jwt');
const { getRepositoryToken } = require('@nestjs/typeorm');
const root =
  process.env.VISION_OTP_TEST_BUILD === 'check' ? '../dist/otp-check/modules/' : '../dist/modules/';
const { AuthGuard } = require(root + 'auth/auth.guard');
const { VisionOtpModule, VisionOtpService, OtpAccount } = require(root + 'vision-config/vision-otp.module');

async function fixture(allowHttp = true) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'vision-otp-'));
  const rows = new Map();
  const keyFile = path.join(dir, 'master.key');
  const repository = {
    count: async () => rows.size,
    find: async () => structuredClone([...rows.values()]),
    findOneBy: async ({ id }) => structuredClone(rows.get(id)),
    insert: async (item) => rows.set(item.id, structuredClone(item)),
    update: async ({ id, revision }, patch) => {
      const row = rows.get(id);
      if (!row || row.revision !== revision) return { affected: 0 };
      Object.assign(row, structuredClone(patch));
      if (row.id !== id) {
        rows.delete(id);
        rows.set(row.id, row);
      }
      return { affected: 1 };
    },
  };
  const jwt = new JwtService({ secret: randomBytes(32).toString('hex') });
  const mod = await Test.createTestingModule({
    imports: [ConfigModule.forRoot({ ignoreEnvFile: true, isGlobal: true }), VisionOtpModule],
    providers: [
      { provide: JwtService, useValue: jwt },
      { provide: APP_GUARD, useClass: AuthGuard },
    ],
  })
    .overrideProvider(ConfigService)
    .useValue({
      get: (k) =>
        ({
          ADMIN_USERS: 'operator-admin',
          VISION_OTP_KEY_FILE: keyFile,
          VISION_OTP_ALLOW_HTTP: String(allowHttp),
        })[k],
    })
    .overrideProvider(getRepositoryToken(OtpAccount))
    .useValue(repository)
    .compile();
  const app = mod.createNestApplication();
  app.setGlobalPrefix('api');
  await app.listen(0, '127.0.0.1');
  const url = await app.getUrl();
  const token = jwt.sign({ sub: 'operator-admin' });
  async function request(route, body, user = 'admin', proto = 'http') {
    const headers = { 'content-type': 'application/json' };
    if (proto) headers['x-forwarded-proto'] = proto;
    if (user !== 'guest')
      headers.authorization = 'Bearer ' + (user === 'admin' ? token : jwt.sign({ sub: 'viewer' }));
    const response = await fetch(url + '/api/vision-config/otp/' + route, {
      method: body ? 'POST' : 'GET',
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: response.status, data: await response.json() };
  }
  return {
    url,
    token,
    rows,
    keyFile,
    reinitialize: () => app.get(VisionOtpService).onModuleInit(),
    request,
    close: async () => {
      await app.close();
      await fs.rm(dir, { recursive: true, force: true });
    },
  };
}
module.exports = fixture;
if (require.main === module)
  test('HTTP is opt-in and the private API requires a recognized proxy protocol', async (t) => {
    const f = await fixture(false);
    t.after(f.close);
    assert.equal((await f.request('accounts')).status, 403);
    assert.equal((await f.request('login', {}, 'guest')).status, 403);
    assert.equal((await f.request('accounts', undefined, 'admin', 'https')).status, 200);
  });
if (require.main === module)
  test('HTTP admin enrollment, mandatory activation, single-use across stations, lockout and revocation', async (t) => {
    const f = await fixture();
    t.after(f.close);
    const { request, rows } = f;
    const card = 'TEST113',
      name = 'Trạm thử';
    const verify = (code, key = card) => request('login', { card: key, code, password: '1' }, 'guest');
    assert.equal((await request('accounts', undefined, 'guest')).status, 401);
    assert.equal((await request('accounts', undefined, 'viewer')).status, 403);
    assert.equal((await request('enroll', { name, card }, 'admin', false)).status, 403);
    assert.equal((await request('enroll', { name, card }, 'viewer')).status, 403);
    assert.equal((await request('login', { card, code: '123456' }, 'guest', false)).status, 403);
    const issued = await request('enroll', { card, name });
    assert.equal(issued.status, 201);
    const { id, enrollment, uri } = issued.data;
    const otp = URI.parse(uri);
    assert.equal(otp.digits, 6);
    assert.equal(otp.period, 30);
    assert.equal(otp.issuer, 'VISION V3');
    const value = otp.generate();
    assert.equal((await verify(value)).status, 401);
    const account = rows.get(id);
    assert.ok(!JSON.stringify(account).includes(otp.secret.base32));
    assert.ok(!JSON.stringify(account).includes(card));
    assert.equal((await request('confirm', { id, enrollment, code: value }, 'viewer')).status, 403);
    assert.equal((await request('confirm', { id, enrollment, code: value })).status, 201);
    assert.equal((await request('enroll', { card, name })).status, 409);
    assert.equal((await verify(value)).status, 401);
    const fresh = otp.generate({ timestamp: Date.now() + 30000 });
    assert.equal((await verify(fresh, 'OTHER')).status, 401);
    const results = await Promise.all([verify(fresh), verify(fresh)]);
    assert.equal(results.filter((r) => r.status === 200 && r.data.verified === true).length, 1);
    assert.equal((await verify(fresh)).status, 401);
    assert.equal((await verify(fresh)).status, 401);
    assert.equal((await verify(fresh)).status, 401);
    assert.equal((await verify(fresh)).status, 429);
    assert.equal((await verify(fresh)).status, 429);
    const list = await request('accounts');
    const item = list.data.find((r) => r.id === id);
    assert.equal(item.status, 'active');
    assert.ok(!('secret' in item) && !('uri' in item));
    const revision = item.revision;
    assert.equal((await request('revoke', { id, revision }, 'viewer')).status, 403);
    assert.equal((await request('revoke', { id, revision })).status, 201);
    assert.equal((await verify(fresh)).status, 401);
    const reset = await request('enroll', { card, name });
    assert.equal(reset.status, 201);
    assert.ok(reset.data.uri !== uri);
    assert.equal((await request('confirm', { id, enrollment, code: value })).status, 409);
    account.state.pendingUntil = Date.now() - 1;
    assert.equal(
      (await request('confirm', { id, enrollment: reset.data.enrollment, code: value })).status,
      409,
    );
    await fs.unlink(f.keyFile);
    assert.equal((await request('enroll', { card, name })).status, 503);
  });
if (require.main === module)
  test('the two initial users can use a password without OTP, both retired cards and old login are blocked', async (t) => {
    const f = await fixture();
    t.after(f.close);
    const { request } = f;
    const login = (card, password, newPassword) => request('login', { card, password, newPassword }, 'guest');
    for (const card of ['030302', '03032002', '012345']) {
      assert.equal((await login(card, '1')).status, 401);
      assert.equal((await request('verify-card', { card }, 'guest')).status, 404);
    }
    for (const card of ['33', 'v1060530']) {
      assert.equal((await login(card, undefined)).status, 401);
      assert.equal((await login(card, 'wrong')).status, 401);
      assert.deepEqual((await login(card, '1')).data, {
        verified: true,
        name: 'Thẻ ' + card.toUpperCase(),
        mode: 'password',
        passwordChanged: false,
      });
      assert.equal((await request('enroll', { card, name: 'Test' })).status, 400);
    }
    assert.equal((await login('33', '1', 'new password')).data.passwordChanged, true);
    await f.reinitialize();
    assert.equal((await login('33', '1')).status, 401);
    assert.equal((await login('33', 'new password')).status, 200);
    assert.equal((await login('V1060530', '1')).status, 200);
    const list = (await request('accounts')).data;
    assert.equal(list.filter((a) => a.otpExempt).length, 2);
    const { id, revision } = list.find((a) => a.name === 'Thẻ 33');
    assert.equal((await request('revoke', { id, revision }, 'viewer')).status, 403);
    assert.equal((await request('revoke', { id, revision })).status, 201);
    await f.reinitialize();
    assert.equal((await login('33', 'new password')).status, 401);
  });
if (require.main === module)
  test('password change requires all factors, keeps OTP single-use and survives QR replacement', async (t) => {
    const f = await fixture();
    t.after(f.close);
    const { request, rows } = f;
    const card = 'TEST456';
    const secretText = 'new secret 01';
    const issue = async () => {
      const { data } = await request('enroll', { card, name: 'User' });
      const otp = URI.parse(data.uri);
      const { id, enrollment } = data;
      const now = Date.now();
      const code = otp.generate({ timestamp: now - 30000 });
      assert.equal((await request('confirm', { id, enrollment, code })).status, 201);
      return { id, code: otp.generate({ timestamp: now }), next: otp.generate({ timestamp: now + 30000 }) };
    };
    const login = (password, code, newPassword) =>
      request('login', { card, password, code, newPassword }, 'guest');
    const { id, code, next } = await issue();
    assert.equal((await request('verify', { card, code }, 'guest')).status, 404);
    assert.equal((await login(undefined, code)).status, 401);
    assert.equal((await login('1', undefined)).status, 401);
    assert.equal((await login('1', code, '   ')).status, 400);
    assert.equal((await login('wrong', code, secretText)).status, 401);
    assert.equal((await login('1', 'oops', secretText)).status, 401);
    assert.equal(rows.get(id).state.passwordHash, undefined);
    assert.deepEqual((await login('1', code, secretText)).data, {
      verified: true,
      name: 'User',
      mode: 'password-otp',
      passwordChanged: true,
    });
    assert.ok(rows.get(id).state.passwordHash.startsWith('scrypt-v1:'));
    assert.ok(!JSON.stringify(rows.get(id)).includes(secretText));
    assert.equal((await login(secretText, code)).status, 401);
    assert.equal((await login('1', next)).status, 401);
    assert.deepEqual((await login(secretText, next)).data, {
      verified: true,
      name: 'User',
      mode: 'password-otp',
      passwordChanged: false,
    });
    const account = (await request('accounts')).data.find((r) => r.id === id);
    assert.ok(!('passwordHash' in account));
    assert.equal((await request('revoke', { id, revision: account.revision })).status, 201);
    const replacement = await issue();
    assert.equal((await login('1', replacement.code)).status, 401);
    assert.equal((await login(secretText, replacement.code)).status, 200);
  });

if (require.main === module)
  test('administrator manages name, ID, password, lock, OTP and old encrypted accounts', async (t) => {
    const f = await fixture();
    t.after(f.close);
    const { request, rows } = f;
    const find = async (card) => (await request('accounts')).data.find((a) => a.card === card);
    const submit = async (card, action, body = {}, who = 'admin') => {
      const { id, revision } = await find(card);
      return request('manage', { id, revision, action, ...body }, who);
    };
    const login = (card, password, code) => request('login', { card, password, code }, 'guest');
    const create = { card: 'NEW001', name: 'Test', create: true, otpExempt: true };
    assert.equal((await request('enroll', create, 'viewer')).status, 403);
    assert.equal((await request('enroll', create)).status, 201);
    assert.equal((await request('enroll', create)).status, 409);
    assert.equal((await login('NEW001', '1')).data.name, 'Test');
    assert.equal((await submit('NEW001', 'password', { password: 'Reset-test' }, 'viewer')).status, 403);
    assert.equal((await submit('NEW001', 'password', { password: 'Reset-test' }, 'guest')).status, 401);
    assert.equal((await submit('NEW001', 'password', { password: 'Reset-test' })).status, 201);
    assert.equal((await login('NEW001', '1')).status, 401);
    assert.equal((await login('NEW001', 'Reset-test')).status, 200);
    assert.ok(!JSON.stringify((await request('accounts')).data).includes('Reset-test'));
    const previous = await find('NEW001');
    assert.equal((await submit('NEW001', 'lock')).status, 201);
    assert.equal(
      (await request('manage', { id: previous.id, revision: previous.revision, action: 'unlock' })).status,
      409,
    );
    assert.equal((await login('NEW001', 'Reset-test')).status, 401);
    assert.equal((await submit('NEW001', 'password', { password: '1' })).status, 201);
    assert.equal((await login('NEW001', '1')).status, 401);
    assert.equal((await submit('NEW001', 'unlock')).status, 201);
    const a = await find('NEW001');
    assert.equal(a.initialPassword, true);
    const issue = await request('enroll', { card: a.card, name: a.name, id: a.id, revision: a.revision });
    assert.equal(issue.status, 201);
    assert.equal((await login('NEW001', '1')).status, 401);
    const otp = URI.parse(issue.data.uri);
    const now = Date.now();
    assert.equal(
      (
        await request('confirm', {
          id: a.id,
          enrollment: issue.data.enrollment,
          code: otp.generate({ timestamp: now - 30000 }),
        })
      ).status,
      201,
    );
    assert.equal((await submit('NEW001', 'edit', { name: 'Renamed', card: '33' })).status, 409);
    assert.equal((await submit('NEW001', 'edit', { name: 'Renamed', card: 'NEW002' })).status, 201);
    assert.equal((await login('NEW001', '1', otp.generate())).status, 401);
    assert.equal((await login('NEW002', '1')).status, 401);
    assert.equal((await login('NEW002', '1', otp.generate())).data.name, 'Renamed');
    const old = await find('NEW002');
    delete rows.get(old.id).state.cardCipher;
    assert.equal((await login('NEW002', '1', otp.generate({ timestamp: now + 30000 }))).status, 200);
    assert.ok(await find('NEW002'));
    assert.equal((await submit('NEW002', 'disableOtp')).status, 201);
    assert.equal((await login('NEW002', '1')).status, 200);
    assert.equal((await submit('33', 'edit', { name: 'Moved', card: 'MOVE33' })).status, 201);
    await f.reinitialize();
    assert.equal(await find('33'), undefined);
    assert.equal((await login('MOVE33', '1')).data.name, 'Moved');
  });

if (require.main === module)
  test('create, reset, change and login accept one character and long passwords without truncation', async (t) => {
    const f = await fixture();
    t.after(f.close);
    const { request } = f;
    const card = 'LENGTH01';
    const create = (password) =>
      request('enroll', { create: true, card, name: 'Test', otpExempt: true, password });
    const login = (password, newPassword) => request('login', { card, password, newPassword }, 'guest');
    const reset = async (password) => {
      const { id, revision } = (await request('accounts')).data.find((r) => r.card === card);
      return request('manage', { id, revision, action: 'password', password });
    };
    const long = 'a'.repeat(255) + 'b';
    assert.equal((await create('')).status, 400);
    assert.equal((await create('x')).status, 201);
    assert.equal((await login('x')).status, 200);
    assert.equal((await reset('  ')).status, 400);
    assert.equal((await reset(long + 'c')).status, 400);
    assert.equal((await login('x', long + 'c')).status, 400);
    assert.equal((await reset(long)).status, 201);
    assert.equal((await login(long.slice(0, 128))).status, 401);
    assert.equal((await login(long, 'y')).status, 200);
    assert.equal((await login('y', 'y')).status, 400);
    assert.equal((await login('y', long)).status, 200);
    assert.equal((await login(long)).status, 200);
    assert.equal((await reset('2')).status, 201);
    assert.equal((await login('2')).status, 200);
  });

if (require.main === module)
  test('admin edits credentials together, deletes a seeded account permanently and can provision a fresh one', async (t) => {
    const f = await fixture();
    t.after(f.close);
    const { request } = f;
    const find = async (card) => (await request('accounts')).data.find((a) => a.card === card);
    const original = await find('33');
    const card = 'EDIT33';
    const login = (password) => request('login', { card, password }, 'guest');
    const edit = {
      id: original.id,
      revision: original.revision,
      action: 'edit',
      card,
      name: 'Edited',
      password: 'sample-new',
    };
    assert.equal((await request('manage', edit, 'viewer')).status, 403);
    assert.equal((await request('manage', { ...edit, password: '' })).status, 400);
    assert.ok(await find('33'));
    assert.equal((await request('manage', edit)).status, 201);
    const current = await find(card);
    assert.equal(current.initialPassword, false);
    assert.equal(current.passwordHash, undefined);
    assert.equal(current.password, undefined);
    assert.equal(
      (
        await request('manage', {
          id: current.id,
          revision: current.revision,
          action: 'edit',
          name: 'Updated',
        })
      ).status,
      201,
    );
    assert.equal((await login('1')).status, 401);
    assert.equal((await login('sample-new')).data.name, 'Updated');
    const remove = { id: current.id, revision: current.revision, action: 'delete' };
    assert.equal((await request('manage', remove)).status, 409);
    remove.revision = (await find(card)).revision;
    assert.equal((await request('manage', remove, 'viewer')).status, 403);
    assert.equal((await request('manage', remove)).status, 201);
    await f.reinitialize();
    assert.equal(await find('33'), undefined);
    assert.equal(await find(card), undefined);
    assert.equal((await login('sample-new')).status, 401);
    const record = f.rows.get(current.id);
    assert.equal(record.state.passwordHash, undefined);
    assert.equal(record.state.cardCipher, undefined);
    assert.equal(record.state.secret, '');
    assert.equal(
      (await request('manage', { ...remove, revision: record.revision, action: 'unlock' })).status,
      409,
    );
    assert.equal((await request('enroll', { card, name: 'Old' })).status, 409);
    assert.equal(
      (await request('enroll', { card, name: 'Fresh', create: true, otpExempt: true, password: 'different' }))
        .status,
      201,
    );
    assert.equal((await request('manage', remove)).status, 409);
    assert.equal((await login('sample-new')).status, 401);
    assert.equal((await login('different')).data.name, 'Fresh');
  });
