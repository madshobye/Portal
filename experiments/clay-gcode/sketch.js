let clay;
let job;
let viewCamera;
let hudCamera;
let statusText = 'Generating toolpath…';
let preview;
let addBottom = false;
let activePreset = 'Coral walls';
let checksText = '';
let exportFilename = '';
let coralVersion = 4;
let v4Dirty = false;
let parameterChangedAt = 0;
const v5Params = { bottomDiameter: 80, topDiameter: 80, height: 80, cells: 22, wave: 2, seed: 42 };
const v5Controls = [
  ['bottomDiameter', 'Bottom diameter · mm', 40, 120, 1],
  ['topDiameter', 'Top diameter · mm', 40, 120, 1],
  ['height', 'Height · mm', 20, 100, 1],
  ['cells', 'Maze branches', 10, 28, 1],
  ['wave', 'Wave strength · mm', 0, 3, 0.05],
  ['seed', 'Pattern seed', 1, 100, 1],
];
const v4Params = { bottomDiameter: 80, topDiameter: 80, height: 80, rings: 5, folds: 6, wave: 0.7, twist: 0.1 };
const v4Controls = [
  ['bottomDiameter', 'Bottom diameter · mm', 40, 120, 1],
  ['topDiameter', 'Top diameter · mm', 40, 120, 1],
  ['height', 'Height · mm', 20, 100, 1],
  ['rings', 'Circular walls', 3, 5, 1],
  ['folds', 'Folds per ring', 4, 8, 1],
  ['wave', 'Wave strength · mm', 0, 1.5, 0.05],
  ['twist', 'Twist · turns', 0, 0.4, 0.01],
];
const coralVersions = [
  { label: 'V1 · Maze', amplitude: 0, wavelength: 12, cycles: 2.3 },
  { label: 'V2 · Waves', amplitude: 4.2, wavelength: 12, cycles: 2.3 },
  { label: 'V3 · Ruffles', amplitude: 2.5, wavelength: 7, cycles: 4 },
  { label: 'V4 · Contact' },
  { label: 'V5 · Spiral' },
];

// Edit this function to design the pot. Angle is radians; t goes from bottom to top.
// The base stays round, then six soft flutes twist through the wall.
function vaseRadius(angle, t) {
  const belly = 30 + 6 * Math.sin(Math.PI * t);
  const flutes = 2.8 * Math.sin(Math.PI * t) * Math.cos(6 * angle - t * Math.PI * 1.4);
  return belly + flutes;
}

async function setup() {
  createCanvas(windowWidth, windowHeight, WEBGL);
  pixelDensity(Math.min(2, window.devicePixelRatio || 1));
  viewCamera = createCamera();
  viewCamera.setPosition(160, -125, 200);
  viewCamera.lookAt(0, 0, 0);
  hudCamera = createCamera();
  try {
    await loadScript('portal/clayGcode.js');
    clay = new PortalClayGcode();
    selectPreset('Coral walls');
  } catch (error) {
    statusText = error.message;
    console.error(error);
  }
}

function selectPreset(name) {
  activePreset = name;
  v4Dirty = false;
  job = null;
  if (preview) freeGeometry(preview);
  preview = null;
  checksText = '';
  try {
    clay = new PortalClayGcode({ floorLayers: addBottom ? 2 : 0 });
    if (name === 'Coral walls') {
      const isV4 = coralVersion === 3;
      const objectHeight = isV4 ? v4Params.height : coralVersion === 4 ? v5Params.height : 80;
      const coral = coralVersion === 4
        ? makeBranchingCoralPaths({ lineWidth: clay.lineWidth, layerHeight: clay.settings.layerHeight, bottom: addBottom, ...v5Params })
        : isV4 ? makeContactCoralPaths({ lineWidth: clay.lineWidth, layerHeight: clay.settings.layerHeight, ...v4Params })
        : makeCoralPaths({ lineWidth: clay.lineWidth,
          layerHeight: clay.settings.layerHeight, height: 80, ...coralVersions[coralVersion] });
      job = clay.generatePaths({ paths: addBottom || coralVersion === 4 ? coral.paths : coralWithoutBottom(coral.paths, clay.settings.layerHeight), height: objectHeight,
        name: `${objectHeight} mm coral ${coralVersions[coralVersion].label}${isV4 ? ' ' + JSON.stringify(v4Params) : coralVersion === 4 ? ' ' + JSON.stringify(v5Params) : ''}` });
      checksText = coralVersion === 4
        ? `${coral.checks.cells} maze branches · continuous spiral · shift ${coral.checks.maxShift.toFixed(2)} mm`
        : isV4 ? `${coral.checks.contactsPerLayer} contact nodes/layer · shift ≤ ${coral.checks.maxShift.toFixed(2)} mm`
        : `Gap ≥ ${coral.checks.conservativeEdgeGap.toFixed(1)} mm · layer shift ≤ ${coral.checks.maxShift.toFixed(2)} mm`;
      exportFilename = `portal-clay-coral-v${coralVersion + 1}-${objectHeight}mm.gcode`;
      v4Dirty = false;
    } else {
      job = clay.generate({ radius: vaseRadius, height: 80, name: '80 mm twisted flute vase' });
      checksText = 'Spiral wall · concentric floor · flat finishing ring';
      exportFilename = 'portal-clay-vase-80mm.gcode';
    }
    preview = buildGeometry(() => {
      noStroke();
      for (const path of job.paths) {
        const top = path.points[0].z >= job.height - 1;
        fill(path.type === 'FLOOR' ? '#bb7952' : top ? '#ffd4b2' : name === 'Coral walls' ? '#e59682' : '#dd9d70');
        for (let start = 0; start < path.points.length - 1; start += 1000) {
          beginShape(TRIANGLE_STRIP);
          for (const p of path.points.slice(start, start + 1001)) {
            vertex(p.x, job.height / 2 - p.z, -p.y);
            vertex(p.x, job.height / 2 - p.z + 0.9, -p.y);
          }
          endShape();
        }
        if (name === 'Coral walls' && coralVersion >= 3 && path.type === 'WALL' && (path.points[0].z === job.height || coralVersion === 4)) {
          fill('#ffe1c5');
          beginShape(TRIANGLE_STRIP);
          const points = coralVersion === 4 ? path.points.filter(p => p.z === job.height) : path.points;
          for (let i = 0; i < points.length; i++) {
            const closed = coralVersion >= 3;
            const p = points[i], a = points[closed ? (i - 1 + points.length - 1) % (points.length - 1) : Math.max(0, i - 1)],
              b = points[closed ? (i + 1) % (points.length - 1) : Math.min(points.length - 1, i + 1)];
            const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
            const dx = -(b.y - a.y) / length * clay.lineWidth / 2;
            const dy = (b.x - a.x) / length * clay.lineWidth / 2;
            vertex(p.x + dx, job.height / 2 - p.z, -p.y - dy);
            vertex(p.x - dx, job.height / 2 - p.z, -p.y + dy);
          }
          endShape();
        }
      }
    });
    statusText = `${job.volumeCm3.toFixed(1)} cm³ clay · ${job.printMinutes.toFixed(1)} min deposition`;
  } catch (error) {
    job = null;
    statusText = error.message;
    console.error(error);
  }
}

function draw() {
  background('#211e1b');
  if (!viewCamera) return;
  setCamera(viewCamera);
  // Global perspective() clones the active camera in p5 v2. Keep orbit changes
  // on this persistent camera instead of a temporary copy.
  viewCamera.perspective(PI / 3, width / height, 1, 4000);
  // Reserve the top panel for Slim UI; dragging the pot rotates the camera.
  const isV4 = activePreset === 'Coral walls' && coralVersion === 3;
  const editable = activePreset === 'Coral walls' && coralVersion >= 3;
  const params = isV4 ? v4Params : v5Params;
  const controls = isV4 ? v4Controls : v5Controls;
  if (editable && v4Dirty && !mouseIsPressed && !touches.length && millis() - parameterChangedAt > 500) selectPreset(activePreset);
  const panelBottom = editable ? 550 : 276;
  const overPanel = (x, y) => x < (editable ? 340 : 540) && y < panelBottom;
  if (!overPanel(mouseX, mouseY) && touches.every(t => !overPanel(t.x, t.y))) orbitControl(1, 1, 0.7);
  ambientLight(170);
  directionalLight(255, 225, 195, -0.5, 0.8, -1);
  push();
  stroke('#534b41');
  strokeWeight(1);
  const floorY = (job?.height || 80) / 2 + 0.5;
  for (let i = -70; i <= 70; i += 10) {
    line(i, floorY, -70, i, floorY, 70);
    line(-70, floorY, i, 70, floorY, i);
  }
  if (preview) { noStroke(); model(preview); }
  pop();

  // A separate default camera keeps Portal's canvas UI fixed during orbiting.
  setCamera(hudCamera);
  noLights();
  hudCamera.camera(0, 0, height / (2 * tan(PI / 6)), 0, 0, 0, 0, 1, 0);
  hudCamera.perspective(PI / 3, width / height, 1, 10000);
  const panelWidth = min(width - 24, 540);
  const style = { x: 12, width: panelWidth, height: 26, fontSize: 13,
    bgColor: '#211e1b', textColor: '#e9d8c6', hAlign: 'left' };
  uiText(`${activePreset.toUpperCase()} / ${job?.height || (isV4 ? v4Params.height : 80)} mm`, { ...style, y: 10, fontSize: 20, height: 32 });
  uiText('Drag to orbit · scroll / pinch to zoom · grid = 10 mm', { ...style, y: 44 });
  uiText(statusText, { ...style, y: 70 });
  uiText(`2 mm nozzle · 1 mm layers · 35 mm/s · ${addBottom ? '2 floor layers' : 'open bottom'}`, { ...style, y: 96 });
  if (uiButton(addBottom ? 'Bottom: on' : 'Bottom: off', { ...style, x: 310, y: 130, width: 130, height: 34,
    bgColor: addBottom ? '#a05c50' : '#3c3530', hAlign: 'center' }).clicked) {
    addBottom = !addBottom;
    selectPreset(activePreset);
  }
  for (const [i, name] of ['Vase', 'Coral walls'].entries()) {
    if (uiButton(name, { ...style, x: 12 + i * 146, y: 130, width: 136, height: 34,
      bgColor: activePreset === name ? '#a05c50' : '#3c3530', hAlign: 'center' }).clicked && activePreset !== name) {
      selectPreset(name);
    }
  }
  if (activePreset === 'Coral walls') {
    const buttonWidth = min(100, (width - 56) / 5);
    for (const [i, version] of coralVersions.entries()) {
      if (uiButton(version.label, { ...style, x: 12 + i * (buttonWidth + 8), y: 170,
        width: buttonWidth, height: 30, fontSize: 12, hAlign: 'center',
        bgColor: i === coralVersion ? '#a05c50' : '#3c3530' }).clicked && i !== coralVersion) {
        coralVersion = i;
        selectPreset('Coral walls');
      }
    }
  }
  uiText(checksText, { ...style, y: 204, fontSize: 12 });
  if (editable) {
    for (const [i, [key, label, minValue, maxValue, step]] of controls.entries()) {
      const control = uiSlider('coral-' + coralVersion + '-' + key, label,
        { min: minValue, max: maxValue, init: params[key], syncValue: params[key] },
        { x: 12, y: 239 + i * 32, width: min(308, width - 24), height: 26,
          fontSize: 12, textColor: '#f6e2d0', trackColor: '#3c3530', fillColor: '#86594b' });
      const value = Number((Math.round(control.value / step) * step).toFixed(2));
      if (value !== params[key]) { params[key] = value; v4Dirty = true; parameterChangedAt = millis(); }
    }
    if (v4Dirty) uiText('Preview updates when you stop adjusting…', { ...style, x: 12, y: 470, width: 320, fontSize: 12 });
  }
  if (job && !(editable && v4Dirty) && uiButton('Download G-code', { ...style, y: editable ? 506 : 235, width: 190, height: 32,
    bgColor: '#c77849', textColor: '#17120f', hAlign: 'center' }).clicked) {
    clay.download(exportFilename);
    statusText = `Download requested: ${exportFilename}`;
  }
  uiText('Geometry checks only; clay stability and E calibration need a dry run.', { ...style, y: height - 36, fontSize: 12 });
}

function windowResized() {
  resizeCanvas(windowWidth, windowHeight);
}
