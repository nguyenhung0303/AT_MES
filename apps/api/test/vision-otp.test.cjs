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
const { VisionOtpModule, OtpAccount } = require(root + 'vision-config/vision-otp.module');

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
    assert.equal((await f.request('verify', {}, 'guest')).status, 403);
    assert.equal((await f.request('accounts', undefined, 'admin', 'https')).status, 200);
  });
if (require.main === module)
  test('HTTP admin enrollment, mandatory activation, single-use across stations, lockout and revocation', async (t) => {
    const f = await fixture();
    t.after(f.close);
    const { request, rows } = f;
    const card = 'TEST113',
      name = 'Trạm thử';
    const verify = (code, key = card) => request('verify', { card: key, code }, 'guest');
    assert.equal((await request('accounts', undefined, 'guest')).status, 401);
    assert.equal((await request('accounts', undefined, 'viewer')).status, 403);
    assert.equal((await request('enroll', { name, card }, 'admin', false)).status, 403);
    assert.equal((await request('enroll', { name, card }, 'viewer')).status, 403);
    assert.equal((await request('verify', { card, code: '123456' }, 'guest', false)).status, 403);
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
    assert.equal(list.data[0].status, 'active');
    assert.ok(!('secret' in list.data[0]) && !('uri' in list.data[0]));
    const revision = list.data[0].revision;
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
