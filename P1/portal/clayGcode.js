/* Algorithmic clay toolpaths. Units: mm, seconds, mm/s; E is absolute mm.
 * Defaults transcribed from the supplied Clay Slicer Vase.gcode, not calibrated hardware.
 */
class PortalClayGcode {
  constructor(options = {}) {
    this.settings = Object.freeze({
      nozzleDiameter: 2, layerHeight: 1, printSpeed: 35,
      flowCm3PerMinute: 4.4, extrusionDiameter: 4.5,
      bedDiameter: 400, maxZ: 400, resolution: 1,
      floorLayers: 2, floorSpacing: 1.4, pauseSeconds: 20, pauseLift: 300,
      travelSpeed: 100, liftSpeed: 25, clearance: 5,
      ...options,
    });
    const s = this.settings;
    for (const [key, value] of Object.entries(s)) {
      if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
        throw new Error(`${key} must be a finite nonnegative number.`);
      }
    }
    for (const key of ['nozzleDiameter', 'layerHeight', 'printSpeed', 'flowCm3PerMinute',
      'extrusionDiameter', 'bedDiameter', 'maxZ', 'resolution', 'floorSpacing',
      'travelSpeed', 'liftSpeed', 'clearance']) {
      if (s[key] <= 0) throw new Error(`${key} must be positive.`);
    }
    if (!Number.isInteger(s.floorLayers)) throw new Error('floorLayers must be an integer.');
    this.area = s.flowCm3PerMinute * 1000 / 60 / s.printSpeed;
    this.lineWidth = this.area / s.layerHeight + s.layerHeight * (1 - Math.PI / 4);
    this.ePerMm = this.area / (Math.PI * (s.extrusionDiameter / 2) ** 2);
    this.job = null;
  }

  // radius(angleRadians, normalizedHeight) returns the toolpath radius in mm.
  // Supported shapes are positive radial contours about the centre of the bed.
  generate({ radius, height = 80, name = 'Algorithmic clay vase' } = {}) {
    this.job = null;
    const s = this.settings;
    if (typeof radius !== 'function') throw new Error('Provide a radius(angle, t) function.');
    const baseZ = Math.max(1, s.floorLayers) * s.layerHeight;
    if (!Number.isFinite(height) || height <= baseZ || height + s.clearance > s.maxZ) {
      throw new Error('Height must exceed the base and fit below maxZ with clearance.');
    }
    if (s.floorLayers && s.pauseSeconds && baseZ + s.pauseLift > s.maxZ) {
      throw new Error('Floor pause lift exceeds maxZ.');
    }
    const paths = [];
    let pointCount = 0;
    const round = n => Number(n.toFixed(3));
    const point = (angle, t, z, factor = 1) => {
      const r = radius(angle, t);
      if (!Number.isFinite(r) || r <= 0) throw new Error('Radius must stay finite and positive.');
      if (r + this.lineWidth / 2 > s.bedDiameter / 2) throw new Error('Toolpath exceeds the circular bed.');
      return { x: round(Math.cos(angle) * r * factor), y: round(Math.sin(angle) * r * factor), z: round(z) };
    };
    const add = (points, p) => {
      const previous = points.at(-1);
      const distance = previous ? PortalClayGcode.distance(previous, p) : 0;
      const steps = Math.max(1, Math.ceil(distance / s.resolution));
      if (pointCount + steps > 250000) throw new Error('Toolpath exceeds 250,000 points; increase resolution.');
      for (let i = 1; i <= steps; i++) {
        const t = i / steps;
        points.push(previous ? {
          x: round(previous.x + (p.x - previous.x) * t),
          y: round(previous.y + (p.y - previous.y) * t),
          z: round(previous.z + (p.z - previous.z) * t),
        } : p);
      }
      pointCount += steps;
    };
    const samples = 360; // One-degree curve sampling; add() further limits segment length.
    if (samples > 250000) throw new Error('Resolution is too small.');
    let baseRadius = 0;
    for (let i = 0; i <= samples; i++) {
      const p = point(i / samples * Math.PI * 2, 0, s.layerHeight);
      baseRadius = Math.max(baseRadius, Math.hypot(p.x, p.y));
    }
    // Nested similar contours connected radially, with spacing from the screenshot.
    for (let layer = 1; layer <= s.floorLayers; layer++) {
      const points = [];
      const rings = Math.max(1, Math.ceil(baseRadius / (this.lineWidth * s.floorSpacing)));
      for (let ring = 0; ring < rings; ring++) {
        const factor = 1 - ring / rings;
        for (let i = 0; i <= samples; i++) {
          add(points, point(i / samples * Math.PI * 2, 0, layer * s.layerHeight, factor));
        }
      }
      add(points, { x: 0, y: 0, z: layer * s.layerHeight });
      paths.push({ type: 'FLOOR', points });
    }
    const wall = [];
    const turns = (height - baseZ) / s.layerHeight;
    const wallSteps = Math.ceil(turns * samples);
    if (wallSteps + pointCount > 250000) throw new Error('Too many wall points; increase resolution.');
    for (let i = 0; i <= wallSteps; i++) {
      const t = i / wallSteps;
      add(wall, point(t * turns * Math.PI * 2, t, baseZ + t * (height - baseZ)));
    }
    paths.push({ type: 'WALL', points: wall });
    const top = [];
    const finalAngle = turns * Math.PI * 2;
    for (let i = 0; i <= samples; i++) {
      add(top, point(finalAngle + i / samples * Math.PI * 2, 1, height));
    }
    paths.push({ type: 'TOP', points: top });
    return this.generatePaths({ paths, height, name });
  }

  // Accept arbitrary planar/open paths as well as radial vase contours.
  // Each path is one continuous extrusion; separate paths use a lifted travel.
  generatePaths({ paths, height, name = 'Algorithmic clay object' } = {}) {
    this.job = null;
    const s = this.settings;
    if (!Array.isArray(paths) || !paths.length) throw new Error('Provide extrusion paths.');
    const copy = [];
    let pointCount = 0;
    for (const path of paths) {
      if (!['FLOOR', 'WALL', 'TOP'].includes(path.type) || !Array.isArray(path.points) || path.points.length < 2) {
        throw new Error('Each path needs a valid type and at least two points.');
      }
      const points = path.points.map(p => {
        if (![p.x, p.y, p.z].every(Number.isFinite)) throw new Error('Coordinates must be finite.');
        const q = Object.fromEntries(['x', 'y', 'z'].map(k => [k, Number(p[k].toFixed(3))]));
        if (q.z <= 0 || q.z + s.clearance > s.maxZ) throw new Error('Path exceeds Z limits.');
        if (Math.hypot(q.x, q.y) + this.lineWidth / 2 > s.bedDiameter / 2) throw new Error('Path exceeds bed.');
        return q;
      });
      pointCount += points.length;
      if (pointCount > 250000) throw new Error('Toolpath exceeds 250,000 points.');
      copy.push({ type: path.type, points });
    }
    let length = 0;
    const bounds = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity, minZ: Infinity, maxZ: -Infinity };
    for (const path of copy) {
      path.points.forEach((p, i) => {
        if (i) length += PortalClayGcode.distance(path.points[i - 1], p);
        for (const axis of ['X', 'Y', 'Z']) {
          bounds['min' + axis] = Math.min(bounds['min' + axis], p[axis.toLowerCase()]);
          bounds['max' + axis] = Math.max(bounds['max' + axis], p[axis.toLowerCase()]);
        }
      });
    }
    if (height !== undefined && (!Number.isFinite(height) || Math.abs(height - bounds.maxZ) > 0.001)) {
      throw new Error('Height must match the highest path point.');
    }
    const firstWall = copy.find(p => p.type === 'WALL');
    if (copy.some(p => p.type === 'FLOOR') && s.pauseSeconds && firstWall &&
        firstWall.points[0].z + s.pauseLift > s.maxZ) throw new Error('Floor pause lift exceeds maxZ.');
    this.job = { name: String(name).replace(/[\r\n]/g, ' '), paths: copy, bounds, height: bounds.maxZ,
      length, volumeCm3: length * this.area / 1000,
      extrusionMm: length * this.ePerMm, printMinutes: length / s.printSpeed / 60,
      lineWidth: this.lineWidth, pointCount };
    return this.job;
  }

  toGcode() {
    if (!this.job) throw new Error('Generate a toolpath first.');
    const s = this.settings;
    const j = this.job;
    const fmt = n => n.toFixed(3);
    const lines = [
      '; Portal algorithmic clay G-code', `; model: ${j.name}`,
      `; nozzle ${s.nozzleDiameter} mm, layer ${s.layerHeight} mm, line width ${this.lineWidth.toFixed(3)} mm`,
      `; speed ${s.printSpeed} mm/s, flow ${s.flowCm3PerMinute} cm3/min, E-diameter ${s.extrusionDiameter} mm (calibrate)`,
      `; height ${j.height} mm, path ${(j.length / 1000).toFixed(2)} m, clay ${j.volumeCm3.toFixed(1)} cm3`,
      `; deposition time ${j.printMinutes.toFixed(1)} min (excludes travels, pause, acceleration)`,
      `; centred XY, bed diameter ${s.bedDiameter} mm; configured Z limit ${s.maxZ} mm`,
      '; UNTESTED ON HARDWARE: verify E calibration and dry-run without clay.',
      'G21 ; millimetres', 'G90 ; absolute XYZ', 'M82 ; absolute extrusion',
      'G28 ; home, matching reference file', 'G92 E0',
    ];
    let current = null;
    let extrusion = 0;
    let paused = false;
    for (const path of j.paths) {
      const first = path.points[0];
      if (!current || PortalClayGcode.distance(current, first) > 0.002) {
        const safeZ = Math.max(current?.z || 0, first.z) + s.clearance;
        if (safeZ > s.maxZ) throw new Error('Travel clearance exceeds maxZ.');
        lines.push(';TYPE:TRAVEL', `G1 Z${fmt(safeZ)} F${s.liftSpeed * 60}`,
          `G0 X${fmt(first.x)} Y${fmt(first.y)} F${s.travelSpeed * 60}`,
          `G1 Z${fmt(first.z)} F${s.liftSpeed * 60}`);
      }
      if (path.type === 'WALL' && j.paths.some(p => p.type === 'FLOOR') && s.pauseSeconds && !paused) {
        lines.push('; pause after floor', `G1 Z${fmt(first.z + s.pauseLift)} F${s.liftSpeed * 60}`,
          `G4 P${Math.round(s.pauseSeconds * 1000)}`, `G1 Z${fmt(first.z)} F${s.liftSpeed * 60}`);
        paused = true;
      }
      current = first;
      lines.push(`;TYPE:${path.type}`);
      for (let i = 1; i < path.points.length; i++) {
        const p = path.points[i];
        extrusion += PortalClayGcode.distance(current, p) * this.ePerMm;
        lines.push(`G1 X${fmt(p.x)} Y${fmt(p.y)} Z${fmt(p.z)} E${extrusion.toFixed(5)}${i === 1 ? ` F${s.printSpeed * 60}` : ''}`);
        current = p;
      }
    }
    lines.push('M400 ; finish queued movement', `G1 Z${fmt(current.z + s.clearance)} F${s.liftSpeed * 60}`,
      '; End: leave head above the final point; no automatic XY move across the pot.');
    return lines.join('\n') + '\n';
  }

  download(filename = 'portal-clay-vase.gcode') {
    const url = URL.createObjectURL(new Blob([this.toGcode()], { type: 'text/plain' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  static distance(a, b) { return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z); }
}
if (typeof window !== 'undefined') window.PortalClayGcode = PortalClayGcode;
if (typeof module !== 'undefined' && module.exports) module.exports = PortalClayGcode;
