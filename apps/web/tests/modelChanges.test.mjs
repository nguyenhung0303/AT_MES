// Run with Node 24 via node --test tests/modelChanges.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { modelChanges } from '../src/features/vision-config/modelChanges.ts';

const recipe = (list, CountPass = 0) => ({
  config: JSON.stringify({ CountPass, FOVs: [{ Id: 'f1', Name: 'FOV 1', Inspections: list }] }),
  autoRun: null,
});
const inspect = (Id, ROI, props = {}) => ({ Id, Name: 'Tem ' + Id, ROI, ...props });
const changes = (a, b) => modelChanges(a, b, 'vi').rows;

test('redrawing an ROI compares geometry and settings, not generated IDs or runtime values', () => {
  const v = (x, id, score, count) =>
    recipe(
      [
        inspect(
          'A',
          { Id: id, Name: 'ROI', Type: 0, Rectangle: { X: x, Width: 80 } },
          { ShapeMatching: { MinScore: score }, HsvColorFilter: { LastPixelCount: count } },
        ),
      ],
      count,
    );
  const rows = changes(v(50, 'first', 0.6, 0), v(0, 'next', 0.8, 12));
  assert.deepEqual(
    rows.map((r) => [r.key, r.from, r.to]),
    [
      ['X', '50', '0'],
      ['MinScore', '0.6', '0.8'],
    ],
  );
  assert.deepEqual(rows[0].path, ['FOV 1', 'Tem A', 'ROI', 'Chữ nhật']);
  assert.equal(rows[1].path.at(-1), 'Shape Matching');
});

test('inserting and reordering inspections keeps each change attached to its original inspection', () => {
  const first = inspect('A', null);
  const circle = (radius) => inspect('B', { Name: 'Vít', Type: 2, Circle: { CenterX: 25, Radius: radius } });
  const rows = changes(recipe([first, circle(30)]), recipe([inspect('C', null), circle(40), first]));
  assert.equal(rows.length, 3);
  const radius = rows.find((r) => r.key === 'Radius');
  assert.deepEqual(radius.path, ['FOV 1', 'Tem B', 'ROI · Vít', 'Hình tròn']);
  assert.equal(radius.from, '30');
  assert.equal(radius.to, '40');
  assert.ok(rows.some((r) => r.to === 'Tem C' && r.from === undefined));
});

test('polygon vertices are numbered, removed regions retain their previous values', () => {
  const poly = (x) =>
    recipe([
      inspect('A', {
        Type: 1,
        Polygon: {
          Points: [
            { X: 5, Y: 6 },
            { X: x, Y: 7 },
          ],
        },
      }),
    ]);
  assert.equal(changes(poly(0), poly(13))[0].path.at(-1), 'Đỉnh 2');
  const deleted = changes(poly(13), recipe([inspect('A', null)]));
  assert.ok(deleted.every((r) => r.to === undefined));
  assert.ok(deleted.some((r) => r.from === 'Đa giác'));
});

test('AutoRun changes show node labels, properties and connections', () => {
  const run = (ms, Connections) => ({
    config: null,
    autoRun: JSON.stringify({
      Nodes: [
        { Id: 'a', Title: 'Start' },
        { Id: 'b', Title: 'Chờ', Properties: { DelayMs: ms } },
      ],
      Connections,
    }),
  });
  const rows = changes(run('100', []), run('200', [{ FromNodeId: 'a', ToNodeId: 'b', FromPort: 'Out' }]));
  assert.deepEqual(
    rows.map((r) => [r.file, r.from, r.to]),
    [
      ['AutoRun', '100', '200'],
      ['AutoRun', undefined, 'Start [Out] → Chờ'],
    ],
  );
  assert.equal(rows[0].path[0], 'Chờ');
});

test('missing files and identical data', () => {
  const a = recipe([]);
  assert.deepEqual(changes(a, a), []);
  assert.equal(changes(a, { ...a, autoRun: '{}' })[0].to, 'AutoRun.json');
});
