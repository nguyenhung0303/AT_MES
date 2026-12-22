// Run after npm run build with node --test test/vision-config.test.cjs.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { randomBytes, createHash } = require('node:crypto');
const { Test } = require('@nestjs/testing');
const { APP_GUARD } = require('@nestjs/core');
const { ConfigModule, ConfigService } = require('@nestjs/config');
const { JwtService } = require('@nestjs/jwt');
const { getRepositoryToken } = require('@nestjs/typeorm');
const src =
  '../dist/' + (process.env.VISION_CONFIG_TEST_BUILD === 'check' ? 'vision-check/' : '') + 'modules/';
const { AuthGuard } = require(src + 'auth/auth.guard');
const { VisionConfigModule } = require(src + 'vision-config/vision-config.module');
const { ConfigStation } = require(src + 'vision-config/config-station.entity');

function memoryRepository() {
  const rows = new Map();
  return {
    async insert(newItem) {
      if (rows.has(newItem.id)) throw Object.assign(new Error(), { code: '23505' });
      rows.set(newItem.id, { history: [], revision: 0, active: null, report: null, ...newItem });
    },
    async update({ id, revision }, fields) {
      const row = rows.get(id);
      if (!row || (revision !== undefined && revision !== row.revision)) return { affected: 0 };
      Object.assign(row, structuredClone(fields));
      return { affected: 1 };
    },
    async find() {
      return structuredClone([...rows.values()]);
    },
    async findOne({ where: { id } }) {
      return structuredClone(rows.get(id));
    },
    async findOneBy({ id }) {
      return structuredClone(rows.get(id));
    },
  };
}

async function fixture() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'mes-config-'));
  const jwt = new JwtService({ secret: randomBytes(32).toString('hex') });
  const mod = await Test.createTestingModule({
    imports: [ConfigModule.forRoot({ ignoreEnvFile: true, isGlobal: true }), VisionConfigModule],
    providers: [
      { provide: JwtService, useValue: jwt },
      { provide: APP_GUARD, useClass: AuthGuard },
    ],
  })
    .overrideProvider(ConfigService)
    .useValue({ get: (k) => ({ ADMIN_USERS: 'approver', VISION_CONFIG_DIR: dir })[k] })
    .overrideProvider(getRepositoryToken(ConfigStation))
    .useValue(memoryRepository())
    .compile();
  const app = mod.createNestApplication();
  app.setGlobalPrefix('api');
  app.useBodyParser('json', { limit: '2mb' });
  await app.listen(0, '127.0.0.1');
  const url = await app.getUrl();
  const accounts = {
    admin: { token: jwt.sign({ sub: 'approver' }) },
    viewer: { token: jwt.sign({ sub: 'viewer' }) },
  };
  async function request(user, method, route, body, status) {
    const machine = !['admin', 'viewer', 'guest'].includes(user);
    const file = Buffer.isBuffer(body);
    const res = await fetch(url + '/api/' + (machine ? 'config/' : 'vision-config/') + route, {
      method,
      headers: {
        Authorization: 'Bearer ' + (accounts[user]?.token || ''),
        'Content-Type': file ? 'application/octet-stream' : 'application/json',
      },
      body: file ? body : JSON.stringify(body),
    });
    const value = await res.text();
    assert.equal(
      res.status,
      status ?? (method === 'POST' ? 201 : 200),
      method + ' ' + route + ' ' + (res.ok ? '' : value.slice(0, 140)),
    );
    return res.headers.get('Content-Type')?.includes('application/json') ? JSON.parse(value) : value;
  }
  const close = async () => {
    await app.close();
    await fs.rm(dir, { recursive: true, force: true });
  };
  try {
    accounts.CCD01 = await request('admin', 'POST', 'machines', { id: 'CCD01' });
  } catch (error) {
    await close();
    throw error;
  }
  return { url, accounts, request, close };
}
module.exports = fixture;

if (require.main === module)
  test('MES user permissions, approval, copy, rollback and station key rotation', async (t) => {
    const api = await fixture();
    t.after(api.close);
    const call = api.request;
    await call('guest', 'GET', 'machines', undefined, 401);
    await call('viewer', 'POST', 'machines', { id: 'CCD02' }, 403);
    await call('admin', 'POST', 'machines', { id: 'CCD01' }, 409);
    await call('admin', 'POST', 'machines', { id: 'CCD02' });
    await call('CCD01', 'GET', 'CCD02/current', undefined, 401);
    await call('CCD01', 'GET', 'CCD01/current', undefined, 204);
    const data = Buffer.from('{"Name":"M1","FOVs":[{"Name":"FOV 1"}]}');
    const hash = createHash('sha256').update(data).digest('hex');
    const file = 'CCD01/blobs/' + hash;
    await call('CCD01', 'PUT', file, Buffer.from('corrupt'), 400);
    await call('CCD01', 'PUT', file, data);
    const submit = (names, status) =>
      call('CCD01', 'POST', 'CCD01/versions', { files: names.map((path) => ({ path, hash })) }, status);
    await submit(['config/../M1.json'], 400);
    await submit(['config/M1.json', 'config/m1.json'], 400);
    await submit(['config/M1.json', 'AutoRun/M1.json'], 400);
    await submit(['config/M1.json']);
    await call('CCD01', 'GET', file, undefined, 404);
    await call('viewer', 'POST', 'CCD01/versions/1/approve', { active: null }, 403);
    await call('admin', 'POST', 'CCD01/versions/1/approve', { active: null });
    assert.equal((await call('CCD01', 'GET', 'CCD01/current')).version, 1);
    assert.equal(await call('CCD01', 'GET', file), data.toString());
    await call('CCD01', 'POST', 'CCD01/report', { state: 'ready', version: 1 });
    await call('admin', 'POST', 'CCD01/versions/1/copy', { active: 1, target: 'CCD02' });
    const machines = (await call('viewer', 'GET', 'machines')).machines;
    assert.equal(machines[1].active, null);
    assert.equal(machines[1].history[0].status, 'pending');
    assert.equal(machines[0].report.version, 1);
    assert.equal(machines[0].keyHash, undefined);
    await submit(['config/M1.json']);
    await call('admin', 'POST', 'CCD01/versions/2/approve', { active: null }, 409);
    await call('admin', 'POST', 'CCD01/versions/2/reject', { active: 1 });
    await call('admin', 'POST', 'CCD01/versions/2/approve', { active: 1 }, 400);
    await submit(['config/M1.json']);
    await call('admin', 'POST', 'CCD01/versions/3/approve', { active: 1 });
    await call('admin', 'POST', 'CCD01/versions/1/restore', { active: 3 });
    assert.equal((await call('CCD01', 'GET', 'CCD01/current')).version, 4);
    await call('admin', 'POST', 'CCD01/rotate', {});
    await call('CCD01', 'GET', 'CCD01/current', undefined, 401);
  });
