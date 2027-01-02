// This file adds the lights that belong to the city: windows, skylights, dock lamps, gas docks, the Metro and boats.
// daynight.js decides how dark it is, and asks this file for its lights.

// ---------- Settings: change these numbers and see what happens! ----------

// What share of windows is lit at different hours (0 is none, 1 is all). In between, it changes slowly.
const WINDOWS_LIT = [
  { hour: 0, share: 0.2 },    // most people are asleep
  { hour: 5, share: 0.2 },
  { hour: 6.5, share: 0.5 },  // getting up
  { hour: 21, share: 0.5 },   // the evening, until 9 pm
  { hour: 21.5, share: 0.28 }, // 9:30 pm: many people have gone to bed
  { hour: 23.5, share: 0.28 }, // 11:30 pm
  { hour: 24, share: 0.2 },
];
const WINDOW_GAP = 4;         // about how many metres there are between one window and the next
const WINDOW_REACH = 6;       // how far light from a window reaches, in metres
const SMALLEST_HOME = 40;     // buildings smaller than this are sheds, with no windows (square metres)
const DOCK_LAMP_GAP = 18;     // metres between the lamps on a dock
const DOCK_LAMP_REACH = 10;   // how far their light reaches, in metres
const BOAT_BEAM = 45;         // how far a speedboat's light reaches, in metres
const CABIN_SHARE = 0.35;     // how many of the bigger boats have a light on inside

const WINDOW_LIGHT = [255, 200, 112];
const DOCK_LIGHT = [255, 222, 160];

// ---------- Windows ----------

// Choose where a building's windows are. We do this once, the first time we see the building at night.
function findWindows(building) {
  if (roofArea(building) < SMALLEST_HOME) return []; // roofs.js
  const dice = makeDice(building); // so a building always has the same windows
  const neighbours = near.buildings.filter((other) => other !== building &&
    other.left < building.right + 2 && other.right > building.left - 2 && other.top < building.bottom + 2 && other.bottom > building.top - 2);
  const p = building.p;
  const windows = [];
  for (let i = 0; i < p.length; i += 2) {
    const endX = p[(i + 2) % p.length];
    const endY = p[(i + 3) % p.length];
    const length = Math.hypot(endX - p[i], endY - p[i + 1]);
    const count = Math.floor(length / WINDOW_GAP);
    if (count === 0) continue;
    const dx = (endX - p[i]) / length;
    const dy = (endY - p[i + 1]) / length;
    // Which side of the wall is outdoors?
    const side = isInside(building, p[i] + dx * length / 2 - dy * 0.3, p[i + 1] + dy * length / 2 + dx * 0.3) ? -1 : 1;
    const outX = -dy * side;
    const outY = dx * side;
    for (let k = 0; k < count; k++) {
      const along = length * (k + 0.5) / count;
      const x = p[i] + dx * along;
      const y = p[i + 1] + dy * along;
      const sleepy = dice(); // the higher this is, the less often the window is lit
      if (isInsideAny(neighbours, x + outX, y + outY)) continue; // a neighbour's wall is in the way
      windows.push({ x, y, angle: Math.atan2(outY, outX), sleepy });
    }
  }
  return windows;
}

// What share of windows is lit right now?
function litShare() {
  const next = WINDOWS_LIT.findIndex((time) => time.hour > hour);
  const from = WINDOWS_LIT[next - 1];
  const to = WINDOWS_LIT[next];
  return from.share + (to.share - from.share) * (hour - from.hour) / (to.hour - from.hour);
}

// The lit windows you might be able to see.
function findLitWindows() {
  const share = litShare();
  const lit = [];
  for (const building of lightBlockers) {
    if (!building.windows) building.windows = findWindows(building);
    for (const pane of building.windows) {
      if (pane.sleepy < share && distanceOffScreen(pane.x, pane.y) < WINDOW_REACH) lit.push(pane);
    }
  }
  return lit;
}

// The windows themselves are bright strips along the wall, and some skylights glow on the roofs.
function drawWindows(windows, dark) {
  pen.save();
  pen.globalAlpha = Math.min(1, dark * 1.5);
  pen.fillStyle = "#ffdf94";
  const view = pen.getTransform();
  for (const { x, y, angle } of windows) {
    pen.translate(x, y);
    pen.rotate(angle);
    pen.fillRect(-0.1, -0.8, 0.45, 1.6);
    pen.setTransform(view);
  }
  const share = litShare();
  pen.fillStyle = "#ffe7ab";
  for (const building of lightBlockers) {
    for (const skylight of building.skylights || []) { // roofs.js
      if (skylight.sleepy < share) pen.fill(skylight.path);
    }
  }
  pen.restore();
}

// ---------- Dock lamps ----------

let dockLamps = [];

// game.js calls this once, when the game starts.
function setUpDockLamps() {
  for (const dock of MAP.piers) {
    let untilNext = DOCK_LAMP_GAP / 2;
    let side = 1;
    for (let i = 0; i < dock.p.length - 2; i += 2) {
      const [x, y, endX, endY] = dock.p.slice(i, i + 4);
      const length = Math.hypot(endX - x, endY - y);
      if (length === 0) continue;
      const dx = (endX - x) / length;
      const dy = (endY - y) / length;
      let along = untilNext;
      for (; along < length; along += DOCK_LAMP_GAP) {
        // Lamps take turns on each side of a dock. On big platforms they go right along the edge.
        const across = dock.closed ? 0 : side * (DOCK_WIDTH / 2 - 0.3); // boats.js
        dockLamps.push({ x: x + dx * along - dy * across, y: y + dy * along + dx * across });
        side = -side;
      }
      untilNext = along - length;
    }
  }
}

function lampsInView() {
  return dockLamps.filter(function (lamp) {
    if (distanceOffScreen(lamp.x, lamp.y) > DOCK_LAMP_REACH) return false;
    if (lamp.isCovered === undefined) lamp.isCovered = isInsideAny(near.buildings, lamp.x, lamp.y);
    return !lamp.isCovered;
  });
}

// The lamp posts are there by day too.
function drawDockLamps() {
  for (const { x, y } of lampsInView()) {
    dot(pen, x, y, 0.42, "#2b3238"); // trees.js
    dot(pen, x, y, 0.26, "#fff1bf");
  }
}

// ---------- Boats ----------

// Work out where a spot on a boat is on the map. "right" is the right-hand side when you face forward.
function spotOnBoat(boat, forward, right) {
  const cos = Math.cos(boat.angle);
  const sin = Math.sin(boat.angle);
  return { x: boat.x + cos * forward - sin * right, y: boat.y + sin * forward + cos * right };
}

// Real boats show red on the left, green on the right and white at the back, so others can tell which way they're going.
function boatLamps(boat) {
  const l = boat.length;
  const w = boat.width;
  return [
    { ...spotOnBoat(boat, l * 0.3, -w * 0.36), color: RED, paint: "#ff4a3d" },
    { ...spotOnBoat(boat, l * 0.3, w * 0.36), color: LAMP_LIGHT.green, paint: "#4dff8b" },
    { ...spotOnBoat(boat, -l * 0.44, 0), color: WHITE, paint: "#ffffff" },
  ];
}

function hasCabinLight(boat) {
  return boat.length >= 10 && (boat.bob * 7.3) % 1 < CABIN_SHARE; // "bob" is random, but never changes
}

function lightBoats(dark) {
  for (const boat of boats) {
    if (!hasCabinLight(boat) || distanceOffScreen(boat.x, boat.y) > 10) continue;
    addGlow(boat.x, boat.y, boat.length * 0.7, WINDOW_LIGHT, 0.8 * dark);
  }
  if (!player.isBoat) return;
  if (!isInSpeedboat()) { // fuel.js
    addGlow(player.x, player.y, 12, DOCK_LIGHT, 0.8 * dark); // a lantern in the rowboat
    return;
  }
  const bow = spotOnBoat(player, player.length * 0.48, 0);
  addBeam(bow.x, bow.y, player.angle, BOAT_BEAM, WHITE, dark);
  addBeam(bow.x, bow.y, player.angle, BOAT_BEAM * 0.6, WHITE, 0.6 * dark);
  addGlow(player.x, player.y, 6, WHITE, 0.4 * dark);
  for (const lamp of boatLamps(player)) addGlow(lamp.x, lamp.y, 5, lamp.color, 0.6 * dark);
}

// ---------- All together ----------

// daynight.js calls this while it adds up the light down at street level.
function lightCity(windows, dark) {
  for (const pane of windows) addPicture("window", pane.x, pane.y, pane.angle, WINDOW_REACH, WINDOW_LIGHT, 0.75 * dark);
  for (const lamp of lampsInView()) addGlow(lamp.x, lamp.y, DOCK_LAMP_REACH, DOCK_LIGHT, 0.85 * dark);
  for (const { x, y, pumpX, pumpY } of GAS_DOCKS) { // fuel.js
    if (distanceOffScreen(x, y) > 16) continue;
    addGlow(pumpX, pumpY, 15, WHITE, 0.8 * dark);
    addGlow(x, y, 7, FIRE, 0.7 * dark);
  }
  for (const stop of METRO_STOPS) { // metro.js
    if (distanceOffScreen(stop.x, stop.y) > 12) continue;
    for (const side of [-1, 1]) {
      const x = stop.x + Math.cos(stop.angle) * 2.75 - Math.sin(stop.angle) * side * 2.3; // where the lamps are drawn
      const y = stop.y + Math.sin(stop.angle) * 2.75 + Math.cos(stop.angle) * side * 2.3;
      addGlow(x, y, 10, DOCK_LIGHT, 0.7 * dark);
    }
  }
  lightBoats(dark);
}

// And this after the city has turned dark, so the lamps themselves stay bright.
function drawCityLamps(windows, dark) {
  drawWindows(windows, dark);
  pen.save();
  pen.globalAlpha = Math.min(1, dark * 1.5);
  for (const { x, y } of lampsInView()) dot(pen, x, y, 0.32, "#fff6d8");
  if (isInSpeedboat()) {
    for (const lamp of boatLamps(player)) dot(pen, lamp.x, lamp.y, 0.28, lamp.paint);
  }
  pen.restore();
}
