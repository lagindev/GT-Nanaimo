// This file draws the ocean: waves rolling onto the shore, and small ripples further out.
// Lakes and rivers stay calm.

// ---------- Settings: change these numbers and see what happens! ----------

const WAVE_SPEED = 2.2;       // how fast waves roll in, in metres per second
const WAVE_GAP = 10;          // metres between one wave and the next
const WAVE_REACH = 30;        // how far from the shore waves start, in metres
const WAVE_FOAM = 1.3;        // how thick the white foam gets, in metres
const WASH_UP = 2.5;          // how far the foam slides up the land, in metres
const RIPPLE_SPACE = 14;      // metres between ripples on the open water (bigger means fewer)

// Colours are red, green and blue, from 0 to 255.
const DEEP_WATER = [47, 111, 143]; // the same blue as the rest of the water
const SHALLOW_WATER = [88, 163, 178];
const FOAM = [236, 246, 247];

// ---------- Setup ----------

let waveTime = 0;

// The lagoon downtown touches the ocean on the map, but it should stay calm like a lake.
// So remember every corner of the lakes, and skip the coastline that follows them.
const lakeCorners = new Set();
for (const lake of MAP.water) {
  for (let i = 0; i < lake.p.length; i += 2) {
    lakeCorners.add(lake.p[i] + "," + lake.p[i + 1]);
  }
}

// Cut the coastline into short pieces, so we only draw the ones on the screen.
const SHORE_PIECE = 30; // points in each piece
const shores = [];

function cutShores() {
  for (const land of MAP.land) {
    const count = land.p.length / 2;
    for (let start = 0; start < count; start += SHORE_PIECE) {
      let piece = [];
      // Each piece runs a little way into the next one, so there are no gaps between them.
      for (let i = start; i <= Math.min(start + SHORE_PIECE, count) + 1; i++) {
        const x = land.p[(i % count) * 2];
        const y = land.p[(i % count) * 2 + 1];
        if (lakeCorners.has(x + "," + y)) {
          addShore(piece);
          piece = [];
        } else {
          piece.push(x, y);
        }
      }
      addShore(piece);
    }
  }
}

function addShore(points) {
  if (points.length < 4) return; // it takes two points to make a line
  const shore = { p: points, left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity };
  for (let i = 0; i < points.length; i += 2) {
    shore.left = Math.min(shore.left, points[i]);
    shore.right = Math.max(shore.right, points[i]);
    shore.top = Math.min(shore.top, points[i + 1]);
    shore.bottom = Math.max(shore.bottom, points[i + 1]);
  }
  shores.push(shore);
}
cutShores();

// game.js calls this while the game isn't paused.
function updateWaves(time) {
  waveTime += time;
}

// ---------- Drawing ----------

// Mix two colours. 0 gives the first one, 1 gives the second, and 0.5 is halfway.
function mixColors(first, second, amount) {
  const mixed = first.map((value, i) => Math.round(value + (second[i] - value) * amount));
  return "rgb(" + mixed.join(",") + ")";
}

// Trace all the coastline that's on the screen, or close enough for its waves to show.
function traceShores(halfWidth, halfHeight) {
  const reach = WAVE_REACH + WAVE_FOAM;
  let found = false;
  pen.beginPath();
  for (const piece of shores) {
    if (piece.right < player.x - halfWidth - reach || piece.left > player.x + halfWidth + reach) continue;
    if (piece.bottom < player.y - halfHeight - reach || piece.top > player.y + halfHeight + reach) continue;
    found = true;
    pen.moveTo(piece.p[0], piece.p[1]);
    for (let i = 2; i < piece.p.length; i += 2) {
      pen.lineTo(piece.p[i], piece.p[i + 1]);
    }
  }
  return found;
}

// This goes on the water before the land is drawn, so the land hides the half we don't want.
function drawWaves(halfWidth, halfHeight) {
  const nearShore = traceShores(halfWidth, halfHeight);
  if (!nearShore && isInsideAny(near.land, player.x, player.y)) return; // no ocean in sight
  drawRipples(halfWidth, halfHeight);
  if (!nearShore) return;

  // A thick line along the coast reaches out to sea. For each wave we draw a line of foam,
  // then a slightly thinner line of water on top, so only the edge of the foam is left.
  // We start far out and work in, so each line covers the middle of the last one.
  traceShores(halfWidth, halfHeight);
  pen.lineCap = "butt";
  const rolled = waveTime * WAVE_SPEED;
  let wave = Math.floor(rolled / WAVE_GAP); // each wave has its own number
  let nextWave = WAVE_REACH - (rolled % WAVE_GAP);
  drawShallows(WAVE_REACH, nextWave);
  while (nextWave > 0) {
    drawFoam(nextWave, wave);
    drawShallows(nextWave, nextWave - WAVE_GAP);
    nextWave -= WAVE_GAP;
    wave -= 1;
  }
  pen.lineCap = "round";
}

// The water gets lighter in small steps as it gets closer to the shore.
function drawShallows(from, to) {
  for (let distance = from; distance > Math.max(to, 0); distance -= 2) {
    pen.strokeStyle = mixColors(DEEP_WATER, SHALLOW_WATER, 1 - distance / WAVE_REACH);
    pen.lineWidth = 2 * distance;
    pen.stroke();
  }
}

// Foam comes in streaks. Each streak is four layers, and the thicker layers are shorter,
// so it ends in a point.
function drawFoam(distance, wave) {
  const closeness = 1 - distance / WAVE_REACH; // 0 is far out, 1 is at the shore
  const thickness = WAVE_FOAM * (0.3 + 0.7 * closeness);
  pen.strokeStyle = mixColors(DEEP_WATER, FOAM, Math.min(1, closeness * 1.2));
  for (let layer = 1; layer <= 4; layer++) {
    const trim = layer * layer * 0.5; // metres to cut from each end
    // These are metres of foam, then metres of gap, and so on.
    pen.setLineDash([30, 5, 18, 9, 42, 7].map((size, i) => (i % 2 === 0 ? size - 2 * trim : size + 2 * trim)));
    pen.lineDashOffset = wave * 37 - trim; // puts the gaps in a different place for each wave
    pen.lineWidth = 2 * (distance + (thickness * layer) / 4);
    pen.stroke();
  }
  pen.setLineDash([]);
  pen.lineDashOffset = 0;
}

// When a wave lands, its foam slides up the land, then slips back and fades.
function drawWash(halfWidth, halfHeight) {
  if (!traceShores(halfWidth, halfHeight)) return;
  const sinceLanding = ((waveTime * WAVE_SPEED - WAVE_REACH) / WAVE_GAP) % 1;
  const landed = (sinceLanding + 1) % 1; // 0 when a wave lands, 1 when the next one does
  pen.strokeStyle = "rgba(" + FOAM.join(",") + "," + 0.75 * (1 - landed) + ")";
  pen.lineWidth = 2 * WASH_UP * Math.sin(Math.PI * Math.sqrt(landed)) + 0.3;
  pen.stroke();
}

// Short, curved ripples that fade in and out on the open water.
function drawRipples(halfWidth, halfHeight) {
  pen.strokeStyle = "rgb(190, 222, 232)";
  pen.lineWidth = 0.3;
  const firstColumn = Math.floor((player.x - halfWidth) / RIPPLE_SPACE) - 1;
  const lastColumn = Math.ceil((player.x + halfWidth) / RIPPLE_SPACE);
  const firstRow = Math.floor((player.y - halfHeight) / RIPPLE_SPACE) - 1;
  const lastRow = Math.ceil((player.y + halfHeight) / RIPPLE_SPACE);
  for (let column = firstColumn; column <= lastColumn; column++) {
    for (let row = firstRow; row <= lastRow; row++) {
      // Mix up the numbers, so each square's ripple looks random but stays the same.
      const random = Math.abs(Math.sin(column * 127.1 + row * 311.7) * 43758.5) % 1;
      const age = (waveTime / 5 + random) % 1;
      const x = (column + random * 0.8) * RIPPLE_SPACE - age * 3;
      const y = (row + ((random * 10) % 1) * 0.8) * RIPPLE_SPACE;
      const size = 1.2 + 1.6 * ((random * 100) % 1);
      pen.globalAlpha = 0.45 * Math.sin(Math.PI * age);
      pen.beginPath();
      pen.moveTo(x - size, y);
      pen.quadraticCurveTo(x, y - size * 0.6, x + size, y);
      pen.stroke();
    }
  }
  pen.globalAlpha = 1;
}
