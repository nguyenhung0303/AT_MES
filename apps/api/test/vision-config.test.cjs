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
  return { url, accounts, request, close, dir };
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
    await call('guest', 'GET', 'access', undefined, 401);
    assert.equal((await call('viewer', 'GET', 'access')).admin, false);
    assert.equal((await call('admin', 'GET', 'access')).admin, true);
    await call('viewer', 'GET', 'machines', undefined, 403);
    const machines = (await call('admin', 'GET', 'machines')).machines;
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

if (require.main === module)
  test('Incoming models, access, automatic save history, restore, access and integrity', async (t) => {
    const { request: call, close, dir } = await fixture();
    t.after(close);
    const model = 'U6-IW(B13-2F-A07)';
    const source = 'Ban-khac-0123456789abcdef';
    const root = path.join(dir, 'Incoming');
    const main = path.join(root, model);
    const alt = path.join(main, source);
    const original = { model, source: 'original' };
    const other = { model, source };
    const preview = (body, status) => call('admin', 'POST', 'models/preview', body, status);
    const restore = (body, status) => call('admin', 'POST', 'models/restore', body, status);
    const list = async () => (await call('admin', 'GET', 'models')).models;
    const config = JSON.stringify({ Name: model, FOVs: [{}] });
    const flow = JSON.stringify({ Nodes: [], Connections: [] });
    const otherFlow = JSON.stringify({ Nodes: [{ Id: 'A' }], Connections: [] });
    assert.deepEqual(await list(), []);
    await fs.mkdir(alt, { recursive: true });
    for (const name of ['.pending-1', 'old-PC', 'partial']) await fs.mkdir(path.join(root, name));
    await fs.writeFile(path.join(root, '.pending-1', 'config.json'), config);
    await fs.writeFile(path.join(root, 'partial', 'config.json'), config);
    for (const d of [main, alt]) await fs.writeFile(path.join(d, 'config.json'), config);
    await fs.writeFile(path.join(main, 'AutoRun.json'), flow);
    await fs.writeFile(path.join(alt, 'AutoRun.json'), otherFlow);
    const rows = await list();
    await call('viewer', 'GET', 'models', undefined, 403);
    assert.equal((await call('admin', 'GET', 'models')).admin, true);
    assert.equal(rows.length, 2);
    assert.equal(rows.find((x) => x.model === model).sources.length, 2);
    assert.equal(rows.find((x) => x.model === 'partial').sources[0].autoRun, null);
    await call('guest', 'GET', 'models', undefined, 401);
    await call('viewer', 'POST', 'models/preview', original, 403);
    await call('viewer', 'POST', 'models/restore', original, 403);
    await preview({ ...other, model: '../outside' }, 400);
    await preview({ ...other, source: '../outside' }, 400);
    await preview({ ...original, model: 'partial' }, 400);
    const first = await preview(original);
    assert.equal(first.autoRun, flow);
    const next = await preview(other);
    assert.equal(next.autoRun, otherFlow);
    assert.equal(first.active, 1);
    assert.equal((await list()).find((x) => x.model === model).history.length, 1);
    async function send(n, autoRun) {
      const id = 'Save-' + String(n).padStart(19, '0') + '-' + 'a'.repeat(32);
      const dir = path.join(main, id);
      await fs.mkdir(dir);
      const files = {};
      for (const [name, data] of Object.entries({ 'config.json': config, 'AutoRun.json': autoRun })) {
        if (!data) continue;
        files[name] = createHash('sha256').update(data).digest('hex');
        await fs.writeFile(path.join(dir, name), data);
      }
      await fs.writeFile(
        path.join(dir, 'save.json'),
        JSON.stringify({ id, model, by: 'editor', kind: 'config', at: new Date(), files }),
      );
      return dir;
    }
    await send(1, otherFlow);
    await send(2, otherFlow);
    await Promise.all([list(), list()]);
    const v3 = await preview({ ...original, source: 'V3' });
    assert.equal(v3.autoRun, otherFlow);
    assert.equal(v3.active, 3);
    assert.equal(v3.isCurrent, true);
    const rewind = { model, source: 'V1', fingerprint: first.fingerprint, active: 3 };
    await restore({ ...rewind, active: 1 }, 409);
    await restore({ ...rewind, fingerprint: next.fingerprint }, 409);
    assert.equal((await restore(rewind)).version, 4);
    await restore(rewind, 409);
    const v4 = await preview({ ...original, source: 'V4' });
    assert.equal(v4.autoRun, flow);
    assert.equal((await preview({ ...original, source: 'V3' })).autoRun, otherFlow);
    await send(3, null);
    const corrupt = await send(4, flow);
    await fs.writeFile(path.join(corrupt, 'AutoRun.json'), otherFlow);
    const row = (await list()).find((x) => x.model === model);
    assert.equal(row.failures, 1);
    assert.deepEqual(
      row.history.map((x) => x.version),
      [5, 4, 3, 2, 1],
    );
    assert.equal(row.history[1].source, 'V1');
    assert.equal(row.history[1].by, 'approver');
    assert.equal(row.history[2].by, 'editor');
    assert.equal((await preview({ ...original, source: 'V5' })).autoRun, null);
    await fs.writeFile(path.join(dir, 'Approved', model, 'V1', 'AutoRun.json'), otherFlow);
    await preview({ ...original, source: 'V1' }, 409);
    await call('CCD01', 'GET', 'CCD01/current', undefined, 204);
  });
