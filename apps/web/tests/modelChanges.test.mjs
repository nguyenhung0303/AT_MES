// Run with Node 24 via node --test tests/modelChanges.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { displayValue, modelChanges } from '../src/features/vision-config/modelChanges.ts';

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

const mark = (id, x = 150) =>
  inspect(
    id,
    { Id: 'new-roi', Name: 'ROI', Type: 0, Rectangle: { X: x, Y: 20, Width: 250, Height: 75, Angle: 0 } },
    { Name: 'MARK' },
  );
test('whole MARK add/delete and ROI-only delete each have a single unambiguous entry', () => {
  const full = recipe([mark('i')]);
  const empty = recipe([]);
  const del = changes(full, empty);
  assert.equal(del.length, 1);
  assert.equal(del[0].summary, 'Đã xóa mục kiểm tra MARK tại FOV 1');
  const added = changes(empty, full);
  assert.equal(added.length, 1);
  assert.equal(added[0].action, 'add');
  const removed = changes(full, recipe([{ ...mark('i'), ROI: null }]));
  assert.equal(removed.length, 1);
  assert.equal(removed[0].summary, 'Đã xóa ROI (Chữ nhật) của MARK tại FOV 1');
});
test('a unique name with regenerated inspection ID shows the ID change and actual differences', () => {
  const rows = changes(recipe([mark('old')]), recipe([mark('new', 180.12345678)]));
  assert.deepEqual(
    rows.map((r) => r.action),
    ['identity', 'move'],
  );
  assert.equal(rows[1].to, '180.12345678');
  assert.equal(rows[1].summary, 'Đã di chuyển ROI của MARK tại FOV 1');
});
test('duplicate names do not trigger a guessed match and ID matches have priority', () => {
  const rows = changes(recipe([mark('a'), mark('b')]), recipe([mark('a'), mark('c')]));
  assert.deepEqual(
    rows.map((r) => r.action),
    ['add', 'remove'],
  );
  const renamed = changes(recipe([mark('a')]), recipe([{ ...mark('a'), Name: 'new' }, mark('b')]));
  assert.equal(
    renamed.some((r) => r.action === 'identity'),
    false,
  );
  assert.ok(renamed.some((r) => r.key === 'Name' && r.from === 'MARK' && r.to === 'new'));
});
test('group moves, resize and rotation once per ROI while keeping score separate', () => {
  const a = mark('i'),
    b = mark('i', 160);
  Object.assign(b.ROI.Rectangle, { Y: 50, Width: 300, Angle: 75 });
  a.ShapeMatching = { MinScore: 0.8 };
  b.ShapeMatching = { MinScore: 0.85 };
  const rows = changes(recipe([a]), recipe([b]));
  assert.deepEqual(
    rows.map((r) => r.action),
    ['edit', 'edit', 'edit', 'edit', 'edit'],
  );
  assert.equal(new Set(rows.map((r) => r.summary)).size, 2);
  assert.equal(rows[0].summary, 'Đã sửa ROI của MARK tại FOV 1');
  assert.equal(displayValue(rows[0], rows[0].to), '160.00');
  assert.equal(rows.at(-1).summary, 'Đã sửa Shape Matching của MARK tại FOV 1');
});
test('SN movement is shown once without recalculated anchor or OC1/OC2 float noise', () => {
  const sample = (next) =>
    recipe([
      {
        ...mark('sn'),
        Name: 'SN',
        ROI: { Type: 0, Rectangle: { Y: next ? 670.55 : 751.85 } },
        AnchorBaseline: {
          LocalOffsetX: next ? 402.3250858759219 : 402.321561432831,
          RawOffsetY: next ? -124.77 : -43.46,
        },
      },
      {
        Id: 'oc1',
        Name: 'OC1',
        ROI: { Type: 2, Circle: { CenterX: next ? 405.3478088801868 : 405.3478088801867 } },
        AnchorBaseline: { RawOffsetX: next ? -755.691148964041 : -755.6911489640411 },
      },
      {
        Id: 'oc2',
        Name: 'OC2',
        ROI: { Type: 2, Circle: { CenterX: next ? 3776.4197975304064 : 3776.419797530407 } },
      },
    ]);
  const rows = changes(sample(false), sample(true));
  assert.equal(rows.length, 1);
  assert.equal(rows[0].summary, 'Đã di chuyển ROI của SN tại FOV 1');
  assert.deepEqual([rows[0].key, rows[0].from, rows[0].to], ['Y', '751.85', '670.55']);
});
test('ignore invisible coordinate differences but preserve real anchor and precision edits', () => {
  const sample = (next) =>
    recipe([
      {
        ...mark('a', next ? 1.004 : 1.002),
        AnchorMode: next ? 1 : 0,
        AnchorInspectionId: next ? 'B' : 'A',
        ShapeMatching: { MinScore: next ? 0.85501 : 0.855 },
      },
    ]);
  const rows = changes(sample(false), sample(true));
  assert.deepEqual(
    rows.map((row) => row.key),
    ['AnchorMode', 'AnchorInspectionId', 'MinScore'],
  );
  assert.equal(displayValue(rows[2], rows[2].to), '0.85501');
});
