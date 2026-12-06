const { test } = require('node:test');
const assert = require('node:assert/strict');
const Clay = require('../portal/clayGcode.js');

test('80 mm vase exports matching geometry, absolute extrusion, pause and bounded travel', () => {
  const clay = new Clay();
  const job = clay.generate({ height: 80, radius: (a, t) => 30 + 6 * Math.sin(Math.PI * t) + 2.8 * Math.sin(Math.PI * t) * Math.cos(6 * a - t * Math.PI * 1.4) });
  assert.equal(job.bounds.maxZ, 80);
  assert.ok(job.bounds.maxX - job.bounds.minX + job.lineWidth <= 81);
  assert.ok(job.bounds.maxY - job.bounds.minY + job.lineWidth <= 81);
  assert.ok(Math.abs(job.lineWidth - 2.31) < 0.01);
  const wall = job.paths.find(p => p.type === 'WALL').points;
  for (let i = 1; i < wall.length; i++) assert.ok(wall[i].z >= wall[i - 1].z);
  const code = clay.toGcode();
  assert.match(code, /G21[\s\S]*G90[\s\S]*M82/);
  assert.match(code, /G1 Z302\.000 F1500\nG4 P20000\nG1 Z2\.000 F1500/);
  assert.doesNotMatch(code, /NaN|Infinity/);
  let e = 0;
  let count = 0;
  const expected = job.paths.flatMap(p => p.points.slice(1));
  for (const line of code.split('\n')) {
    const z = line.match(/\bZ(-?[\d.]+)/);
    if (z) assert.ok(Number(z[1]) >= 0 && Number(z[1]) <= clay.settings.maxZ);
    const match = line.match(/^G1 X([\d.-]+) Y([\d.-]+) Z([\d.-]+) E([\d.-]+)/);
    if (!match) continue;
    const nextE = Number(match[4]);
    assert.ok(nextE >= e);
    e = nextE;
    assert.deepEqual({ x: +match[1], y: +match[2], z: +match[3] }, expected[count++]);
  }
  assert.equal(count, expected.length);
  assert.ok(Math.abs(e - job.extrusionMm) < 0.00001);
  assert.ok(Math.abs(e * Math.PI * 2.25 ** 2 / 1000 - job.volumeCm3) < 0.00001);
});

test('rejects invalid settings, oversize shapes and excessive pause lifts', () => {
  assert.throws(() => new Clay({ printSpeed: 0 }));
  assert.throws(() => new Clay({ floorLayers: 1.5 }));
  assert.throws(() => new Clay().generate({ radius: () => NaN }));
  assert.throws(() => new Clay().generate({ radius: () => 200 }), /bed/);
  assert.throws(() => new Clay({ maxZ: 200 }).generate({ radius: () => 30 }), /pause/);
  assert.throws(() => new Clay().generate({ radius: () => 30, height: 400 }), /Height/);
});

test('failed regeneration cannot export a stale valid job', () => {
  const clay = new Clay();
  clay.generate({ radius: () => 30, height: 10 });
  assert.throws(() => clay.generate({ radius: () => -1 }));
  assert.throws(() => clay.toGcode(), /Generate/);
});

const { makeCoralPaths, coralSegmentDistance, coralSpacing } = require('../../experiments/clay-gcode/coral.js');

test('all coral versions keep clearance, support and the 80 mm envelope', () => {
  for (const options of [ { amplitude: 0 }, { amplitude: 4.2 }, { amplitude: 2.5, wavelength: 7, cycles: 4 } ]) {
    const clay = new Clay();
    const coral = makeCoralPaths({ lineWidth: clay.lineWidth, ...options });
    assert.ok(coral.checks.conservativeEdgeGap >= 1.2);
    assert.ok(coral.checks.maxShift <= coral.checks.supportLimit);
    const job = clay.generatePaths({ paths: coral.paths, height: 80 });
    assert.equal(job.height, 80);
    assert.ok(job.bounds.maxX - job.bounds.minX + job.lineWidth <= 80);
    assert.ok(job.bounds.maxY - job.bounds.minY + job.lineWidth <= 80);
    const walls = job.paths.filter(p => p.type === 'WALL');
    assert.equal(walls.length, 78);
    for (let i = 1; i < walls.length; i++) {
      const a = walls[i - 1].points.at(-1), b = walls[i].points[0];
      assert.ok(Math.hypot(a.x - b.x, a.y - b.y) <= coral.checks.supportLimit + 0.001);
    }
    assert.match(clay.toGcode(), /G4 P20000/);
    assert.ok(Number.isFinite(job.extrusionMm));
  }
});

test('spacing detects crossings and over-aggressive growth is rejected', () => {
  assert.equal(coralSegmentDistance({x:0,y:0},{x:10,y:10},{x:0,y:10},{x:10,y:0}), 0);
  const loop = [{x:0,y:0},{x:20,y:20},{x:40,y:20},{x:40,y:0},{x:0,y:20}];
  assert.equal(coralSpacing(loop, 3.5).ok, false);
  assert.throws(() => makeCoralPaths({ lineWidth: new Clay().lineWidth, amplitude: 12 }), /close|clearance|shifts/);
});

test('custom paths reject invalid travel and copy user-owned point arrays', () => {
  const clay = new Clay();
  const paths = [{type:'WALL',points:[{x:0,y:0,z:1},{x:10,y:0,z:1}]}];
  const job = clay.generatePaths({paths});
  paths[0].points[0].x = 500;
  assert.equal(job.paths[0].points[0].x, 0);
  assert.throws(() => clay.generatePaths({paths}), /bed/);
  assert.throws(() => clay.toGcode(), /Generate/);
  assert.throws(() => clay.generatePaths({paths:[{type:'WALL',points:[{x:0,y:0,z:399},{x:10,y:0,z:399}]}]}), /Z limits/);
});

const { makeContactCoralPaths } = require('../../experiments/clay-gcode/coral.js');

test('V4 keeps touching circular walls for straight, bowl and tapered profiles', () => {
  for (const dimensions of [
    { bottomDiameter: 80, topDiameter: 80, height: 80 },
    { bottomDiameter: 60, topDiameter: 90, height: 60 },
    { bottomDiameter: 90, topDiameter: 60, height: 60 },
  ]) {
    const clay = new Clay();
    const result = makeContactCoralPaths({ lineWidth: clay.lineWidth, wave: 0.7, twist: 0.1, ...dimensions });
    assert.ok(result.checks.minimumCentreGap >= clay.lineWidth * 0.65);
    assert.ok(result.checks.widestContact < clay.lineWidth);
    assert.ok(result.checks.maxShift <= result.checks.supportLimit);
    assert.equal(result.checks.contactPairs, 4);
    const job = clay.generatePaths({ paths: result.paths, height: dimensions.height });
    assert.equal(job.height, dimensions.height);
    const walls = job.paths.filter(p => p.type === 'WALL');
    assert.equal(walls.length, (dimensions.height - 2) * 5);
    for (const path of walls) {
      const z = path.points[0].z;
      const t = (z - 3) / (dimensions.height - 3);
      const diameter = dimensions.bottomDiameter + t * (dimensions.topDiameter - dimensions.bottomDiameter);
      for (const p of path.points) {
        assert.ok(Math.hypot(p.x, p.y) + clay.lineWidth / 2 <= diameter / 2 + 0.002);
      }
      assert.deepEqual(path.points[0], path.points.at(-1));
    }
    assert.match(clay.toGcode(), /G4 P20000/);
  }
});

test('V4 rejects invalid and unsupported aggressive size changes', () => {
  const lineWidth = new Clay().lineWidth;
  assert.throws(() => makeContactCoralPaths({lineWidth, rings: 2}));
  assert.throws(() => makeContactCoralPaths({lineWidth, topDiameter: NaN}));
  assert.throws(() => makeContactCoralPaths({lineWidth, bottomDiameter: 50, topDiameter: 120, height: 20}), /fast|overlap|room|pinch/);
});

test('bottomless coral starts on bed, preserves height and omits floor pause', () => {
  const { coralWithoutBottom } = require('../../experiments/clay-gcode/coral.js');
  const clay = new Clay({floorLayers:0});
  const original = makeCoralPaths({lineWidth:clay.lineWidth});
  const paths = coralWithoutBottom(original.paths);
  const job = clay.generatePaths({paths,height:80});
  assert.equal(job.bounds.minZ, 1);
  assert.equal(job.height, 80);
  assert.equal(job.paths.some(p => p.type === 'FLOOR'), false);
  assert.doesNotMatch(clay.toGcode(), /G4 P|TYPE:FLOOR/);
  assert.equal(original.paths[0].type, 'FLOOR');
});

test('V5 exports one uninterrupted spiral wall with no internal travels', () => {
  const {makeBranchingCoralPaths}=require('../../experiments/clay-gcode/coral.js');
  for(const bottom of [false,true]) {
    const clay=new Clay({floorLayers:bottom?2:0});
    const coral=makeBranchingCoralPaths({lineWidth:clay.lineWidth,bottom});
    const job=clay.generatePaths({paths:coral.paths,height:80});
    const walls=job.paths.filter(p=>p.type==='WALL');
    assert.equal(walls.length,1);
    assert.equal(job.bounds.minZ,1);
    assert.equal(job.height,80);
    const points=walls[0].points;
    for(let i=1;i<points.length;i++) {
      assert.ok(points[i].z>=points[i-1].z);
      assert.ok(Clay.distance(points[i],points[i-1])<1.5);
    }
    const section=clay.toGcode().split(';TYPE:WALL\n')[1].split('M400')[0].trim().split('\n');
    let lastE=-1;
    for(const line of section) {
      assert.match(line,/^G1 X.* Y.* Z.* E/);
      const e=+line.match(/ E([\d.]+)/)[1];
      assert.ok(e>=lastE);lastE=e;
    }
    assert.ok(Math.abs(lastE-job.extrusionMm)<0.00001);
  }
});

test('export never disables motors or power at the end or during printing', () => {
  const clay = new Clay();
  clay.generate({radius:()=>30,height:10});
  const commands = clay.toGcode().split('\n').map(line=>line.split(';')[0].trim());
  assert.equal(commands.some(line=>/^M(?:18|84|81)\b/i.test(line)), false);
});
