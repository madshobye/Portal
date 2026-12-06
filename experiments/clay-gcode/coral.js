// A rounded Hilbert maze grows into one continuous folded wall.
// Kept separate from the preview: Node tests and the browser use the same geometry.
function makeCoralPaths({ lineWidth, layerHeight = 1, height = 80, amplitude = 4.2, wavelength = 12, cycles = 2.3, seed = 17 } = {}) {
  if (![lineWidth, layerHeight, height, amplitude, wavelength, cycles].every(Number.isFinite) || lineWidth <= 0 ||
      layerHeight <= 0 || height <= layerHeight * 2 || amplitude < 0 || wavelength <= 0 || cycles <= 0) throw new Error('Invalid coral dimensions.');
  if (!Number.isInteger(height / layerHeight)) throw new Error('Coral height must be a whole number of layers.');
  const n = 8;
  const base = [];
  // Hilbert index -> XY; consecutive cells connect without crossing.
  for (let index = 0; index < n * n; index++) {
    let x = 0, y = 0, t = index;
    for (let size = 1; size < n; size *= 2) {
      const rx = 1 & (t >> 1), ry = 1 & (t ^ rx);
      if (ry === 0) {
        if (rx === 1) { x = size - 1 - x; y = size - 1 - y; }
        [x, y] = [y, x];
      }
      x += size * rx; y += size * ry; t >>= 2;
    }
    base.push({ x: (x - 3.5) * 8.5, y: (y - 3.5) * 8.5 });
  }
  let rounded = base;
  for (let pass = 0; pass < 3; pass++) {
    const next = [rounded[0]];
    for (let i = 0; i < rounded.length - 1; i++) {
      const a = rounded[i], b = rounded[i + 1];
      next.push({ x: a.x * 0.75 + b.x * 0.25, y: a.y * 0.75 + b.y * 0.25 },
        { x: a.x * 0.25 + b.x * 0.75, y: a.y * 0.25 + b.y * 0.75 });
    }
    next.push(rounded.at(-1)); rounded = next;
  }
  // Uniform samples make spacing and inter-layer support checks meaningful.
  const curve = [rounded[0]];
  for (let i = 1; i < rounded.length; i++) {
    const a = rounded[i - 1], b = rounded[i];
    const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 0.8));
    for (let j = 1; j <= steps; j++) curve.push({ x: a.x + (b.x - a.x) * j / steps, y: a.y + (b.y - a.y) * j / steps });
  }
  const noise = (x, y) => {
    const hash = (a, b) => {
      const v = Math.sin(a * 127.1 + b * 311.7 + seed * 74.7) * 43758.5453;
      return (v - Math.floor(v)) * 2 - 1;
    };
    const ix = Math.floor(x), iy = Math.floor(y);
    const smooth = t => t * t * (3 - 2 * t);
    const u = smooth(x - ix), v = smooth(y - iy);
    return (hash(ix, iy) * (1 - u) + hash(ix + 1, iy) * u) * (1 - v) +
      (hash(ix, iy + 1) * (1 - u) + hash(ix + 1, iy + 1) * u) * v;
  };
  const paths = [];
  // Two solid-ish raster floors, entirely inside the 80 mm envelope.
  const half = 38;
  const rows = Math.ceil(2 * half / (lineWidth * 0.95));
  for (let layer = 1; layer <= 2; layer++) {
    const points = [];
    for (let row = 0; row <= rows; row++) {
      const y = -half + row * 2 * half / rows;
      const direction = row % 2 ? -1 : 1;
      for (let step = 0; step <= 96; step++) {
        const x = direction * (-half + step * 2 * half / 96);
        points.push({ x: layer === 1 ? x : y, y: layer === 1 ? y : x, z: layer * layerHeight });
      }
    }
    paths.push({ type: 'FLOOR', points });
  }
  const minCentreGap = lineWidth + 1.2;
  const supportLimit = lineWidth * 0.3;
  let maxShift = 0, minimumGap = Infinity;
  let previous = null;
  const layers = height / layerHeight;
  for (let layer = 3; layer <= layers; layer++) {
    const z = layer * layerHeight;
    const t = (layer - 3) / Math.max(1, layers - 3);
    const growth = amplitude * Math.sin(t * Math.PI / 2);
    const points = curve.map(p => {
      // Composition of two shears stays injective in continuous space.
      const x = p.x + growth * noise(p.y / wavelength + 4, t * cycles);
      const y = p.y + growth * noise(x / (wavelength + 1) + 16, t * cycles * 0.91 + 8);
      return { x: Number(x.toFixed(3)), y: Number(y.toFixed(3)), z };
    });
    const check = coralSpacing(points, minCentreGap);
    minimumGap = Math.min(minimumGap, check.minimum);
    if (!check.ok) throw new Error(`Coral folds too close at Z${z}: reduce amplitude or line width.`);
    if (previous) {
      for (let i = 0; i < points.length; i++) {
        const shift = Math.hypot(points[i].x - previous[i].x, points[i].y - previous[i].y);
        maxShift = Math.max(maxShift, shift);
        if (shift > supportLimit) throw new Error(`Coral shifts too far between layers at Z${z}.`);
      }
    }
    previous = points;
    // Alternate direction: each layer starts over the preceding endpoint.
    paths.push({ type: 'WALL', points: layer % 2 ? points : [...points].reverse() });
  }
  // Bound the space between discrete layers too: each segment shifts at most
  // maxShift, so two neighbouring branches can close by no more than twice that.
  const conservativeGap = minimumGap - 2 * maxShift;
  if (conservativeGap < minCentreGap) throw new Error('Insufficient clearance between layers.');
  return { paths, checks: { minimumGap, edgeGap: minimumGap - lineWidth,
    conservativeEdgeGap: conservativeGap - lineWidth,
    maxShift, supportLimit, minCentreGap, layers: layers - 2 } };
}

// Exact 2D segment distances with a spatial grid. Excludes only local neighbours
// within two bead-clearance lengths along the curve, not other maze branches.
function coralSpacing(points, required, closed = false) {
  const grid = new Map();
  const lengths = [0];
  for (let i = 1; i < points.length; i++) lengths[i] = lengths[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
  let minimum = Infinity;
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i], b = points[i + 1];
    const cells = [];
    const seen = new Set();
    for (let x = Math.floor((Math.min(a.x, b.x) - required) / required); x <= Math.floor((Math.max(a.x, b.x) + required) / required); x++) {
      for (let y = Math.floor((Math.min(a.y, b.y) - required) / required); y <= Math.floor((Math.max(a.y, b.y) + required) / required); y++) {
        const key = `${x},${y}`;
        cells.push(key);
        for (const j of grid.get(key) || []) {
          if (seen.has(j)) continue;
          seen.add(j);
          const along = lengths[i] - lengths[j + 1];
          const around = lengths.at(-1) - lengths[i + 1] + lengths[j];
          if (along < required * 2 || (closed && around < required * 2)) continue;
          const d = coralSegmentDistance(a, b, points[j], points[j + 1]);
          minimum = Math.min(minimum, d);
          if (d < required) return { ok: false, minimum };
        }
      }
    }
    for (const key of cells) {
      if (!grid.has(key)) grid.set(key, []);
      grid.get(key).push(i);
    }
  }
  return { ok: true, minimum };
}

function coralSegmentDistance(a, b, c, d) {
  const cross = (p, q, r) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  const pointDistance = (p, q, r) => {
    const dx = r.x - q.x, dy = r.y - q.y;
    const t = Math.max(0, Math.min(1, ((p.x - q.x) * dx + (p.y - q.y) * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(p.x - q.x - t * dx, p.y - q.y - t * dy);
  };
  if (cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0) return 0;
  return Math.min(pointDistance(a, c, d), pointDistance(b, c, d), pointDistance(c, a, b), pointDistance(d, a, b));
}
if (typeof module !== 'undefined') module.exports = { makeCoralPaths, coralSpacing, coralSegmentDistance };

// V4: circular ruffled rings with deliberately fused bead edges at repeated nodes.
// Ring order is preserved at every angle; centreline crossings are never intended.
function makeContactCoralPaths({ lineWidth, layerHeight = 1, height = 80,
  rings = 5, folds = 6, wave = 1, twist = 0.2, bottomDiameter = 80, topDiameter = 80 } = {}) {
  if (![lineWidth, layerHeight, height, rings, folds, wave, twist, bottomDiameter, topDiameter].every(Number.isFinite) ||
      lineWidth <= 0 || layerHeight <= 0 || height <= 3 * layerHeight ||
      bottomDiameter < 40 || bottomDiameter > 120 || topDiameter < 40 || topDiameter > 120 ||
      !Number.isInteger(height / layerHeight) || !Number.isInteger(rings) || rings < 3 || rings > 5 ||
      !Number.isInteger(folds) || folds < 4 || folds > 8 || wave < 0 || wave > 1.5 || twist < 0 || twist > 0.4) {
    throw new Error('V4 parameters are outside the supported ranges.');
  }
  const radiusLimit = bottomDiameter / 2 - lineWidth / 2 - 0.2;
  const contactDistance = lineWidth * 0.92;
  const samples = 360;
  const round = n => Number(n.toFixed(3));
  const paths = [];
  for (let layer = 1; layer <= 2; layer++) {
    const points = [];
    const count = Math.ceil(radiusLimit / (lineWidth * 0.95));
    for (let ring = 0; ring < count; ring++) {
      const radius = radiusLimit * (1 - ring / count);
      for (let i = 0; i <= samples; i++) {
        const a = i / samples * Math.PI * 2;
        points.push({ x: round(radius * Math.cos(a)), y: round(radius * Math.sin(a)), z: layer * layerHeight });
      }
    }
    points.push({ x: 0, y: 0, z: layer * layerHeight });
    paths.push({ type: 'FLOOR', points });
  }
  const layerCount = height / layerHeight;
  const supportLimit = lineWidth * 0.3;
  let previous = null, maxShift = 0, minimumCentreGap = Infinity;
  let widestContact = 0;
  for (let layer = 3; layer <= layerCount; layer++) {
    const t = (layer - 3) / (layerCount - 3);
    const outerRadius = (bottomDiameter + (topDiameter - bottomDiameter) * t) / 2 - lineWidth / 2 - 0.2;
    const innerRadius = Math.max(lineWidth * 2, outerRadius * 0.21);
    const spacing = (outerRadius - innerRadius + contactDistance / 2 - wave) / (rings - 0.5);
    const ruffle = (spacing - contactDistance) / 2;
    if (ruffle <= 0 || innerRadius - ruffle - wave <= lineWidth) throw new Error('Too little room: increase diameter or reduce rings/waves.');
    const contours = [];
    for (let ring = 0; ring < rings; ring++) {
      const points = [];
      for (let i = 0; i <= samples; i++) {
        const angle = i / samples * Math.PI * 2;
        const phase = angle - twist * Math.PI * 2 * t;
        // Shared coherent waves retain the same radial contact spacing.
        const ripple = wave * Math.sin(t * Math.PI / 2) *
          (0.65 * Math.sin(3 * angle + t * Math.PI * 4) + 0.35 * Math.sin(5 * angle - t * Math.PI * 3));
        const radius = innerRadius + ring * spacing + (ring % 2 ? -1 : 1) * ruffle * Math.cos(folds * phase) + ripple;
        points.push({ x: round(radius * Math.cos(angle)), y: round(radius * Math.sin(angle)), z: layer * layerHeight });
      }
      // Only the familiar local neighbours along this closed contour are exempt.
      if (!coralSpacing(points, lineWidth * 0.65, true).ok) throw new Error('V4 folds pinch too tightly; reduce folds or rings.');
      contours.push(points);
    }
    const contacts = coralRingContacts(contours, lineWidth);
    minimumCentreGap = Math.min(minimumCentreGap, contacts.minimum);
    if (contacts.minimum < lineWidth * 0.65) throw new Error('V4 walls overlap too deeply; reduce folds or waves.');
    for (let ring = 0; ring < rings - 1; ring++) {
      const gap = contacts.pairs.get(`${ring}:${ring + 1}`);
      if (!Number.isFinite(gap) || gap > lineWidth) throw new Error('V4 wall contact was lost.');
      widestContact = Math.max(widestContact, gap);
    }
    if (previous) {
      contours.forEach((points, ring) => points.forEach((p, i) => {
        const shift = Math.hypot(p.x - previous[ring][i].x, p.y - previous[ring][i].y);
        maxShift = Math.max(maxShift, shift);
        if (shift > supportLimit) throw new Error('V4 changes too fast between layers; reduce twist or waves.');
      }));
    }
    previous = contours;
    contours.forEach(points => paths.push({ type: 'WALL', points }));
  }
  return { paths, checks: { minimumCentreGap, widestContact, maxShift, supportLimit,
    contactsPerLayer: (rings - 1) * folds, nominalEdgeOverlap: lineWidth - contactDistance,
    contactPairs: rings - 1, layers: layerCount - 2 } };
}

function coralRingContacts(contours, lineWidth) {
  const grid = new Map(), pairs = new Map();
  let minimum = Infinity;
  contours.forEach((points, ring) => {
    for (let i = 0; i < points.length - 1; i++) {
      const a = points[i], b = points[i + 1], cells = [], seen = new Set();
      for (let x = Math.floor((Math.min(a.x, b.x) - lineWidth) / lineWidth); x <= Math.floor((Math.max(a.x, b.x) + lineWidth) / lineWidth); x++) {
        for (let y = Math.floor((Math.min(a.y, b.y) - lineWidth) / lineWidth); y <= Math.floor((Math.max(a.y, b.y) + lineWidth) / lineWidth); y++) {
          const key = `${x},${y}`;
          cells.push(key);
          for (const other of grid.get(key) || []) {
            if (other.ring === ring || seen.has(other)) continue;
            seen.add(other);
            const distance = coralSegmentDistance(a, b, other.a, other.b);
            minimum = Math.min(minimum, distance);
            const pair = `${other.ring}:${ring}`;
            pairs.set(pair, Math.min(pairs.get(pair) ?? Infinity, distance));
            if (ring - other.ring > 1 && distance < lineWidth) throw new Error('Non-neighbouring V4 rings collide.');
          }
        }
      }
      const segment = { a, b, ring };
      for (const key of cells) {
        if (!grid.has(key)) grid.set(key, []);
        grid.get(key).push(segment);
      }
    }
  });
  return { minimum, pairs };
}
if (typeof module !== 'undefined') Object.assign(module.exports, { makeContactCoralPaths, coralRingContacts });

// Remove the floor without leaving walls suspended at Z3 or shortening the object.
function coralWithoutBottom(paths, layerHeight = 1) {
  const walls = paths.filter(path => path.type !== 'FLOOR');
  if (!walls.length) throw new Error('No walls to print.');
  const firstZ = Math.min(...walls.map(path => path.points[0].z));
  const firstLayer = walls.filter(path => path.points[0].z === firstZ);
  const foundation = [];
  for (let z = layerHeight; z < firstZ - 0.001; z += layerHeight) {
    for (const path of firstLayer) foundation.push({ type: path.type,
      points: path.points.map(p => ({ ...p, z })) });
  }
  return [...foundation, ...walls];
}
if (typeof module !== 'undefined') module.exports.coralWithoutBottom = coralWithoutBottom;


// V5: the single boundary of a thickened random tree, spiralled continuously.
function makeBranchingCoralPaths({ lineWidth, height=80, layerHeight=1, seed=42,
  cells=22, wave=2, bottomDiameter=80, topDiameter=80, bottom=false } = {}) {
  if (![lineWidth,height,layerHeight,seed,cells,wave,bottomDiameter,topDiameter].every(Number.isFinite) ||
    lineWidth<=0 || layerHeight<=0 || height<4*layerHeight || !Number.isInteger(height/layerHeight) ||
    !Number.isInteger(cells) || cells<10 || cells>28 || wave<0 || wave>3 ||
    Math.min(bottomDiameter,topDiameter)<40 || Math.max(bottomDiameter,topDiameter)>120) throw new Error('Invalid V5 parameters.');
  let state=seed>>>0;
  const random=()=>{state=(1664525*state+1013904223)>>>0;return state/4294967296;};
  const id=(x,y)=>`${x},${y}`;
  const nodes=new Set([id(0,0)]), occupied=new Set([id(0,0)]);
  const frontier=[];
  const expand=(x,y)=>{for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]]) {
    if(Math.hypot(x+dx,y+dy)<=3) frontier.push({x,y,nx:x+dx,ny:y+dy});
  }};
  expand(0,0);
  while(nodes.size<cells && frontier.length) {
    const e=frontier.splice(Math.floor(random()*frontier.length),1)[0];
    if(nodes.has(id(e.nx,e.ny)))continue;
    nodes.add(id(e.nx,e.ny));
    for(let i=1;i<=3;i++)occupied.add(id(e.x*3+(e.nx-e.x)*i,e.y*3+(e.ny-e.y)*i));
    expand(e.nx,e.ny);
  }
  // Oriented exposed edges trace one contour because the underlying graph is a tree.
  const boundary=new Map();
  for(const cell of occupied) {
    const [x,y]=cell.split(',').map(Number);
    if(!occupied.has(id(x,y-1)))boundary.set(id(x,y),[x+1,y]);
    if(!occupied.has(id(x+1,y)))boundary.set(id(x+1,y),[x+1,y+1]);
    if(!occupied.has(id(x,y+1)))boundary.set(id(x+1,y+1),[x,y+1]);
    if(!occupied.has(id(x-1,y)))boundary.set(id(x,y+1),[x,y]);
  }
  const start=boundary.keys().next().value;
  let cursor=start, curve=[];
  do {
    const [x,y]=cursor.split(',').map(Number);curve.push({x:x-0.5,y:y-0.5});
    const next=boundary.get(cursor);if(!next)throw new Error('Maze boundary is disconnected.');
    cursor=id(...next);
    if(curve.length>boundary.size)throw new Error('Maze boundary did not close.');
  }while(cursor!==start);
  if(curve.length!==boundary.size)throw new Error('Maze contains more than one loop.');
  for(let pass=0;pass<3;pass++) {
    const next=[];
    curve.forEach((a,i)=>{const b=curve[(i+1)%curve.length];
      next.push({x:a.x*.75+b.x*.25,y:a.y*.75+b.y*.25},{x:a.x*.25+b.x*.75,y:a.y*.25+b.y*.75});});
    curve=next;
  }
  // Resample by arc length, retaining all the rounded maze folds.
  const extent=Math.max(...curve.map(p=>Math.hypot(p.x,p.y)));
  const maxScale=(Math.max(bottomDiameter,topDiameter)/2-lineWidth/2-wave*1.5-.2)/extent;
  let accumulated=0;const sampled=[curve[0]];
  for(let i=0;i<curve.length;i++) {
    let a=curve[i],b=curve[(i+1)%curve.length];
    let length=Math.hypot(b.x-a.x,b.y-a.y)*maxScale;
    while(accumulated+length>=.65) {
      const t=(.65-accumulated)/length;
      a={x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t};sampled.push(a);
      length*=1-t;accumulated=0;
    }
    accumulated+=length;
  }
  const at=(p,t,z)=>{
    const scale=((bottomDiameter+(topDiameter-bottomDiameter)*t)/2-lineWidth/2-wave*1.5-.2)/extent;
    const amp=wave*Math.sin(t*Math.PI/2);
    const x=p.x*scale+amp*(.65*Math.sin(p.y*maxScale/9+t*7)+.35*Math.sin(p.y*maxScale/4-t*5));
    const y=p.y*scale+amp*(.7*Math.sin(x/11-t*6)+.3*Math.sin(x/5+t*8));
    return {x:+x.toFixed(3),y:+y.toFixed(3),z:+z.toFixed(3)};
  };
  const baseZ=bottom?2*layerHeight:layerHeight;
  const turns=(height-baseZ)/layerHeight;
  let previous=null,maxShift=0,minGap=Infinity;
  for(let turn=0;turn<=turns;turn++) {
    const ring=sampled.map(p=>at(p,turn/turns,baseZ+turn*layerHeight));ring.push(ring[0]);
    const check=coralSpacing(ring,lineWidth*.85,true);
    if(!check.ok)throw new Error('Maze walls pinch too closely: increase diameter or reduce cells/waves.');
    minGap=Math.min(minGap,check.minimum);
    if(previous)ring.forEach((p,i)=>{maxShift=Math.max(maxShift,Math.hypot(p.x-previous[i].x,p.y-previous[i].y));});
    previous=ring;
  }
  if(maxShift>lineWidth*.3)throw new Error('V5 changes too quickly: increase height or reduce taper/waves.');
  const paths=[];
  if(bottom) {
    const radius=bottomDiameter/2-lineWidth/2-.2;
    for(let layer=1;layer<=2;layer++) {
      const points=[],count=Math.ceil(radius/(lineWidth*.95));
      for(let ring=0;ring<count;ring++)for(let i=0;i<=360;i++)points.push({x:radius*(1-ring/count)*Math.cos(i*Math.PI/180),y:radius*(1-ring/count)*Math.sin(i*Math.PI/180),z:layer*layerHeight});
      points.push({x:0,y:0,z:layer*layerHeight});paths.push({type:'FLOOR',points});
    }
  }
  const points=sampled.map(p=>at(p,0,baseZ));points.push(at(sampled[0],0,baseZ));
  for(let i=1;i<=turns*sampled.length;i++) {
    const t=i/(turns*sampled.length);
    points.push(at(sampled[i%sampled.length],t,baseZ+t*(height-baseZ)));
  }
  for(let i=1;i<=sampled.length;i++)points.push(at(sampled[i%sampled.length],1,height));
  paths.push({type:'WALL',points});
  return {paths,checks:{cells:nodes.size,maxShift,minGap,continuous:true,turns}};
}
if(typeof module!=='undefined')module.exports.makeBranchingCoralPaths=makeBranchingCoralPaths;
