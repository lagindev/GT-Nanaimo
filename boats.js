// This file ties up boats along the docks. The map only has the docks, so the boats are made up.
// They bob in the waves. You can steal the rowboats and speedboats, but not the others.

// ---------- Settings: change these numbers and see what happens! ----------

const BOAT_SHARE = 0.45;      // how many of the places along a dock have a boat (0 is none, 1 is all)
const BOAT_GAP = 1.5;         // the space between one boat and the next, in metres
const BOB_SIZE = 0.12;        // how far they move in the waves, in metres (0 keeps them still)

const ROWBOAT_SPEED = 2.78;   // top speed in metres per second (2.78 is 10 km/h)
const SPEEDBOAT_SPEED = 27.78; // 27.78 is 100 km/h
const SAND_GRIP = 8;          // how quickly sand stops a boat: a lower number slides farther up the shore
const LANDING_DISTANCE = 3.5; // how close a dock or the shore must be for you to climb out, in metres
const SPEECH_TIME = 3;        // how many seconds a speech bubble stays up
const CANT_DRIVE = "I can't figure out how to drive it!";
const ESCAPED = "Ha! They can't follow me out here!";

// Sizes are in metres. "chance" is how common each kind is. You can only drive the ones with a top speed.
const BOAT_KINDS = [
  { name: "rowboat", chance: 2, length: 3.4, width: 1.5, draw: drawRowboat, topSpeed: ROWBOAT_SPEED, push: 1.5, turn: 1.1, colors: ["#b5793f", "#8f5a33", "#4f7f9b"] },
  { name: "speedboat", chance: 4, length: 6.5, width: 2.4, draw: drawSpeedboat, topSpeed: SPEEDBOAT_SPEED, push: 7, turn: 1.5, colors: ["#d8433a", "#2d6fb0", "#f0b430", "#2f8f86"] },
  { name: "sailboat", chance: 5, length: 10, width: 3.1, draw: drawSailboat, colors: ["#2b4c7e", "#3f7d54", "#9c3b36", "#39424a"] },
  { name: "fishing boat", chance: 3, length: 11.5, width: 3.8, draw: drawFishingBoat, colors: ["#2f6f4f", "#2d5f9e", "#b5372c"] },
  { name: "yacht", chance: 1, length: 14, width: 4.2, draw: drawYacht, colors: ["#31445a", "#6b4a35"] },
];
const DOCK_WIDTH = 3;         // game.js draws the docks this wide

let boats = [];               // every boat except the one you're driving
let allBoats = [];            // every boat there is
let wake = [];                // the white water behind your boat
let canClimbOut = false;      // is there somewhere to get out?
let nextLandingCheck = 0;
let speech = null;            // what the player is saying, or null

// ---------- Tying them up ----------

// game.js calls this once, when the game starts.
function setUpBoats() {
  for (const dock of MAP.piers) {
    if (dock.closed) continue; // These are big platforms, not docks.
    const roll = plotDice(Math.round(dock.p[0]), Math.round(dock.p[1])); // trees.js
    for (let i = 0; i < dock.p.length - 2; i += 2) {
      for (const side of [-1, 1]) tieBoats(dock, i, side, roll);
    }
  }
  allBoats = boats.slice();
}

// Put every boat back where it was tied up. walking.js calls this when the game starts again somewhere.
function returnBoats() {
  boats = allBoats.slice();
  for (const boat of boats) Object.assign(boat, boat.home, { speed: 0, gas: TANK_TIME }); // fuel.js
  wake = [];
  speech = null;
}

// Go along one side of one straight piece of dock, and leave a boat here and there.
function tieBoats(dock, i, side, roll) {
  const [x, y, endX, endY] = dock.p.slice(i, i + 4);
  const length = Math.hypot(endX - x, endY - y);
  const dx = (endX - x) / length;
  const dy = (endY - y) / length;
  let along = 0.5;
  while (along < length) {
    const kind = pickKind(BOAT_KINDS, roll); // trees.js
    const isUsed = roll() < BOAT_SHARE;
    const isTurned = roll() < 0.5;
    const color = kind.colors[Math.floor(roll() * kind.colors.length)];
    const bob = roll() * Math.PI * 2;
    const middle = along + kind.length / 2;
    along += kind.length + BOAT_GAP;
    if (!isUsed || along > length + BOAT_GAP) continue;

    const across = side * (DOCK_WIDTH / 2 + kind.width / 2 + 0.4);
    const boat = {
      x: x + dx * middle - dy * across,
      y: y + dy * middle + dx * across,
      angle: Math.atan2(dy, dx) + (isTurned ? Math.PI : 0),
      length: kind.length,
      width: kind.width,
      isBoat: true,
      speed: 0,
      gas: TANK_TIME, // fuel.js (only speedboats use it)
      kind,
      color,
      bob, // so they don't all rock at the same moment
    };
    boat.home = { x: boat.x, y: boat.y, angle: boat.angle };
    if (canFloat(boat)) boats.push(boat);
  }
}

// Is there enough open ocean for this boat?
function canFloat(boat) {
  if (boats.some((other) => vehiclesTouch({ ...boat, length: boat.length + 1, width: boat.width + 0.6 }, other))) return false;
  const reach = boat.length / 2 + 2;
  const isClose = (s) => s.right > boat.x - reach && s.left < boat.x + reach && s.bottom > boat.y - reach && s.top < boat.y + reach;
  const land = MAP.land.filter(isClose);
  const lakes = MAP.water.filter(isClose);
  const docks = MAP.piers.filter(isClose);
  const roads = MAP.roads.filter(isClose);
  const buildings = MAP.buildings.filter(isClose);
  const cos = Math.cos(boat.angle);
  const sin = Math.sin(boat.angle);
  for (const ahead of [-0.5, -0.25, 0, 0.25, 0.5]) {
    for (const across of [-0.5, 0, 0.5]) {
      const a = ahead * (boat.length + 0.6);
      const b = across * (boat.width + 0.4);
      const x = boat.x + cos * a - sin * b;
      const y = boat.y + sin * a + cos * b;
      if (isInsideAny(land, x, y) || isInsideAny(lakes, x, y) || isInsideAny(buildings, x, y)) return false;
      if (docks.some((pier) => (pier.closed ? isInside(pier, x, y) : distanceToLine(pier, x, y) < DOCK_WIDTH / 2))) return false;
      if (roads.some((road) => distanceToLine(road, x, y) < road.w / 2 + 1)) return false;
    }
  }
  return true;
}

// ---------- Getting in and out ----------

// walking.js calls this when the player presses E beside a boat.
function takeBoat(boat) {
  if (!boat.kind.topSpeed) {
    say(CANT_DRIVE);
    return;
  }
  boats = boats.filter((other) => other !== boat);
  player = boat;
  player.speed = 0;
  canClimbOut = true;
  // The police can't follow you onto the water, so you've escaped.
  if (isChasing()) {
    escapeChase(); // chase.js
    say(ESCAPED);
  }
  playDoor();
}

// Find the closest place to get out. "isAllowed" decides which places are good enough.
// Usually that's somewhere to stand: a dock, a beach or the shore. The answer is null if there isn't one.
function findLanding(boat, isAllowed = canStand) {
  const places = [];
  const reach = boat.length / 2 + LANDING_DISTANCE;
  for (let x = boat.x - reach; x <= boat.x + reach; x += 0.6) {
    for (let y = boat.y - reach; y <= boat.y + reach; y += 0.6) {
      const distance = distanceToVehicle(boat, x, y);
      if (distance > 0.5 && distance < LANDING_DISTANCE) places.push({ x, y, distance });
    }
  }
  places.sort((a, b) => a.distance - b.distance);
  const vehicles = allVehicles().concat(boats);
  return places.find((place) => isAllowed(place.x, place.y, vehicles)) || null;
}

// Climb out onto land if it's close enough. Otherwise, jump in the water and swim!
// The answer is false if the boat is going too fast.
function leaveBoat() {
  if (Math.abs(player.speed) > EXIT_SPEED) return false;
  const place = findLanding(player) || findLanding(player, canWalkOrSwim); // swimming.js
  if (place === null) return false;
  const boat = player;
  boat.speed = 0;
  boats.push(boat);
  player = makePerson(place.x, place.y, Math.atan2(place.y - boat.y, place.x - boat.x));
  playDoor();
  return true;
}

function say(text) {
  speech = { text, time: SPEECH_TIME };
}

// ---------- Driving a boat ----------

const WAKE_TIME = 2.5; // seconds before the white water fades away

// Is this boat touching land, a dock, a bridge, the edge of the map or another boat?
// The answer is "shore", "something hard" (a dock, a building, another boat...) or null if nothing is in the way.
function boatIsBlocked(boat) {
  let blockedBy = null;
  for (const { x, y } of pointsAround(boat)) {
    const offMap = x < MAP.bounds.minX + 5 || x > MAP.bounds.maxX - 5 || y < MAP.bounds.minY + 5 || y > MAP.bounds.maxY - 5;
    if (offMap || isOnPier(x, y) || isInsideAny(near.buildings, x, y)) return "something hard";
    if (!isDeepWater(x, y)) blockedBy = isWater(x, y) ? "something hard" : "shore"; // over water, it's a bridge
  }
  if (boats.some((other) => vehiclesTouch(other, boat))) return "something hard";
  return blockedBy;
}

// Points around the edge of the boat, starting from the front. "ahead" is 0.5 at the front and -0.5 at the back.
function pointsAround(boat) {
  const cos = Math.cos(boat.angle);
  const sin = Math.sin(boat.angle);
  const edge = [[0.5, 0], [0.35, -0.3], [0.35, 0.3], [0.1, -0.48], [0.1, 0.48], [-0.2, -0.5], [-0.2, 0.5], [-0.5, -0.38], [-0.5, 0], [-0.5, 0.38]];
  return edge.map(([ahead, across]) => ({
    ahead,
    x: boat.x + cos * ahead * boat.length - sin * across * boat.width,
    y: boat.y + sin * ahead * boat.length + cos * across * boat.width,
  }));
}

// Which end of the boat is up on the sand? 1 is the front, -1 is the back and 0 means it's floating.
function findBeachedEnd(boat) {
  const onSand = pointsAround(boat).filter((point) => !isWater(point.x, point.y));
  if (onSand.length === 0) return 0;
  const total = onSand.reduce((sum, point) => sum + point.ahead, 0);
  return total >= 0 ? 1 : -1;
}

// game.js calls this instead of driving a car, while the player is in a boat.
function driveBoat(time) {
  const boat = player;
  const { topSpeed, push, turn, name } = boat.kind;
  // With an empty tank, the engine stops and the boat drifts to a stop.
  const wantsToGo = keys.ArrowUp || keys.KeyW || keys.ArrowDown || keys.KeyS;
  const hasPower = name !== "speedboat" || burnGas(boat, wantsToGo, time); // fuel.js
  const up = hasPower && (keys.ArrowUp || keys.KeyW);
  const down = hasPower && (keys.ArrowDown || keys.KeyS);
  const left = keys.ArrowLeft || keys.KeyA;
  const right = keys.ArrowRight || keys.KeyD;

  // Boats have no brakes. Space and reverse only slow them down gently.
  if (keys.Space) boat.speed = moveToward(boat.speed, 0, push * 1.5 * time);
  else if (up) boat.speed = moveToward(boat.speed, topSpeed, push * time);
  else if (down) boat.speed = moveToward(boat.speed, -Math.min(3, topSpeed * 0.6), push * 1.5 * time);
  else boat.speed = moveToward(boat.speed, 0, push * 0.4 * time);

  const before = { x: boat.x, y: boat.y, angle: boat.angle };
  const wasBlocked = boatIsBlocked(boat);
  const beachedEnd = wasBlocked === "shore" ? findBeachedEnd(boat) : 0;
  // Sand stops the boat from going any farther up the shore, even with the gas on. Going back to the water is easy.
  if (beachedEnd !== 0 && Math.sign(boat.speed) === beachedEnd) {
    boat.speed = moveToward(boat.speed, 0, (push * 1.5 + 2 + Math.abs(boat.speed) * SAND_GRIP) * time);
  }
  // A boat can turn slowly even when it's hardly moving.
  const grip = Math.min(1, 0.35 + Math.abs(boat.speed) / 5) * (boat.speed < -0.2 ? -1 : 1) * (beachedEnd !== 0 ? 0.3 : 1);
  if (left) boat.angle -= turn * grip * time;
  if (right) boat.angle += turn * grip * time;
  boat.x += Math.cos(boat.angle) * boat.speed * time;
  boat.y += Math.sin(boat.angle) * boat.speed * time;

  const blockedBy = boatIsBlocked(boat);
  if (blockedBy === "shore") {
    // Slide up the sand, but always keep the back half of the boat in the water.
    if (!isWater(boat.x, boat.y)) {
      Object.assign(boat, before);
      boat.speed = 0;
    } else if (!wasBlocked && !slideClear(boat)) {
      playSandSwoosh(Math.abs(boat.speed)); // sound.js
    }
  } else if (blockedBy && wasBlocked !== blockedBy && !slideClear(boat)) {
    // Bump! Boats bounce off things, but they don't take any damage.
    Object.assign(boat, before);
    if (Math.abs(boat.speed) > 2) playCrash(Math.abs(boat.speed) * 0.6);
    boat.speed *= -0.3;
  }

  // Leave some white water behind.
  const last = wake[wake.length - 1];
  const isMoving = Math.abs(boat.speed) > 1.5;
  if (isMoving && (!last || Math.hypot(last.x - boat.x, last.y - boat.y) > boat.length * 0.5 + 0.5)) {
    const back = boat.length * 0.45 * Math.sign(boat.speed);
    wake.push({ x: boat.x - Math.cos(boat.angle) * back, y: boat.y - Math.sin(boat.angle) * back, angle: boat.angle, age: 0, width: boat.width });
  }

  if (name === "rowboat") {
    // You hear each stroke of the oars instead of an engine.
    const stroke = boat.stroke || 0;
    if (up || down) boat.stroke = stroke + time * 4 * (up ? 1 : -1);
    if (Math.floor((boat.stroke || 0) / (Math.PI * 2)) !== Math.floor(stroke / (Math.PI * 2))) playOars();
  } else if (hasPower) {
    updateSpeedboatSound(boat.speed, up || down); // the V8, in sound.js
  } else {
    stopSpeedboatSound();
    if (wantsToGo && !boat.wasTrying) playStarter(); // ruh-ruh-ruh... but it won't start
    boat.wasTrying = wantsToGo;
  }
  updateSound(0, false, false, false); // the car's engine is off
  streetBox.textContent = "On the water";
  speedBox.textContent = Math.round(Math.abs(boat.speed) * 3.6) + " km/h";
}

// If the boat is just scraping something, such as when it turns away from a dock, slide it sideways a little.
function slideClear(boat) {
  const { x, y } = boat;
  for (const distance of [0.1, 0.25, 0.45]) {
    for (const side of [-1, 1]) {
      boat.x = x - Math.sin(boat.angle) * distance * side;
      boat.y = y + Math.cos(boat.angle) * distance * side;
      if (!boatIsBlocked(boat)) return true;
    }
  }
  return false;
}

// game.js calls this about 60 times a second.
function updateBoats(time) {
  for (const spot of wake) spot.age += time;
  wake = wake.filter((spot) => spot.age < WAKE_TIME);
  if (speech !== null) {
    speech.time -= time;
    if (speech.time <= 0) speech = null;
  }
  nextLandingCheck -= time;
  if (player.isBoat && nextLandingCheck <= 0) {
    nextLandingCheck = 0.4;
    canClimbOut = Math.abs(player.speed) < EXIT_SPEED && findLanding(player) !== null;
  }
}

// ---------- Drawing ----------

function drawBoats() {
  drawWake();
  for (const boat of boats) {
    if (distanceOffScreen(boat.x, boat.y) < 10) drawBoat(boat);
  }
}

function drawBoat(boat) {
  const rock = Math.sin(waveTime * 1.3 + boat.bob); // waves.js
  const drift = Math.cos(waveTime * 0.9 + boat.bob) * BOB_SIZE;
  pen.save();
  pen.translate(boat.x - Math.sin(boat.angle) * drift * 0.5, boat.y + Math.cos(boat.angle) * drift * 0.5);
  pen.rotate(boat.angle + rock * BOB_SIZE * 0.12);
  // A shadow on the water, then the boat.
  pen.fillStyle = "rgba(15, 45, 65, 0.35)";
  hullPath(boat.length * 1.03, boat.width * 1.25);
  pen.fill();
  boat.kind.draw(boat.length, boat.width, boat.color);
  if (boat === player) drawSailor(boat);
  pen.restore();
}

// That's you, sitting in the boat.
function drawSailor(boat) {
  const isRowing = boat.kind.name === "rowboat";
  const x = isRowing ? 0 : -boat.length * 0.08;
  const y = isRowing ? 0 : boat.width * 0.15;
  if (isRowing) {
    // The oars swing back and forth as you row.
    const swing = Math.sin(boat.stroke || 0) * 0.6;
    pen.strokeStyle = "#d9b27c";
    pen.lineWidth = 0.14;
    pen.beginPath();
    for (const side of [-1, 1]) {
      pen.moveTo(0.1, side * 0.3);
      pen.lineTo(0.1 + Math.sin(swing) * 1.9, side * (0.3 + Math.cos(swing) * 1.9));
    }
    pen.stroke();
  }
  pen.fillStyle = SHIRT_COLOR;
  pen.beginPath();
  pen.ellipse(x, y, 0.3, 0.5, 0, 0, Math.PI * 2);
  pen.fill();
  dot(pen, x, y, 0.26, "#5a3a22"); // trees.js
}

// White water spreads out behind your boat, and fades away.
function drawWake() {
  for (const { x, y, angle, age, width } of wake) {
    const spread = width * 0.35 + age * 1.3;
    pen.globalAlpha = 0.5 * (1 - age / WAKE_TIME);
    for (const side of [-1, 1]) {
      dot(pen, x - Math.sin(angle) * spread * side, y + Math.cos(angle) * spread * side, 0.25 + age * 0.2, "#e6f2f4");
    }
  }
  pen.globalAlpha = 1;
}

// A speech bubble above the player's head. It's always the same size, however far out the view is.
function drawSpeech() {
  if (speech === null) return;
  pen.save();
  pen.setTransform(1, 0, 0, 1, canvas.width / 2, canvas.height / 2 - 1.5 * zoom - 16);
  pen.font = "bold 18px system-ui, sans-serif";
  pen.textAlign = "center";
  const width = speech.text.length * 9.6 + 28;
  pen.globalAlpha = Math.min(1, speech.time * 3); // It fades at the end.
  pen.fillStyle = "white";
  pen.strokeStyle = "#1f2d28";
  pen.lineWidth = 3;
  pen.beginPath();
  pen.roundRect(-width / 2, -42, width, 38, 12);
  pen.stroke();
  pen.fill();
  pen.beginPath(); // the little tail that points at you
  pen.moveTo(-9, -6);
  pen.lineTo(0, 10);
  pen.lineTo(9, -6);
  pen.fill();
  pen.stroke();
  pen.fillRect(-10, -12, 20, 7);
  pen.fillStyle = "#1f2d28";
  pen.fillText(speech.text, 0, -17);
  pen.restore();
}

// The shape of a boat from above: flat at the back, and pointed at the front. It faces right.
function hullPath(l, w) {
  pen.beginPath();
  pen.moveTo(-l / 2, -w * 0.38);
  pen.quadraticCurveTo(-l * 0.1, -w * 0.6, l * 0.2, -w * 0.42);
  pen.quadraticCurveTo(l * 0.4, -w * 0.25, l / 2, 0);
  pen.quadraticCurveTo(l * 0.4, w * 0.25, l * 0.2, w * 0.42);
  pen.quadraticCurveTo(-l * 0.1, w * 0.6, -l / 2, w * 0.38);
  pen.closePath();
}

// A hull with a dark edge, and a deck inside it.
function drawHull(l, w, color, deck) {
  hullPath(l, w);
  pen.fillStyle = color;
  pen.fill();
  pen.strokeStyle = "#22303a";
  pen.lineWidth = 0.14;
  pen.stroke();
  hullPath(l * 0.88, w * 0.74);
  pen.fillStyle = deck;
  pen.fill();
}

function drawBoatPart(color, x, y, width, height) {
  pen.fillStyle = color;
  pen.beginPath();
  pen.roundRect(x, y, width, height, Math.min(width, height) * 0.25);
  pen.fill();
}

function drawRowboat(l, w, color) {
  drawHull(l, w, color, "#5c3b22");
  for (const x of [-0.28, 0, 0.24]) drawBoatPart("#d2a871", l * x - 0.15, -w * 0.36, 0.3, w * 0.72); // seats
}

function drawSpeedboat(l, w, color) {
  drawHull(l, w, color, "#f4f4ef");
  drawBoatPart("#c9b28c", -l * 0.36, -w * 0.3, l * 0.4, w * 0.6); // where people sit
  drawBoatPart("#8a5f45", -l * 0.34, -w * 0.28, l * 0.08, w * 0.56);
  drawBoatPart("#8a5f45", -l * 0.12, -w * 0.26, l * 0.07, w * 0.2);
  drawBoatPart("#8a5f45", -l * 0.12, w * 0.06, l * 0.07, w * 0.2);
  drawBoatPart("#1c2830", l * 0.04, -w * 0.3, l * 0.07, w * 0.6); // windshield
  drawBoatPart("#2b3238", -l * 0.56, -0.3, l * 0.1, 0.6); // motor
}

function drawSailboat(l, w, color) {
  drawHull(l, w, color, "#efe9da");
  drawBoatPart("#fbfbf6", -l * 0.1, -w * 0.22, l * 0.34, w * 0.44); // cabin
  drawBoatPart("#1c2830", -l * 0.02, -w * 0.17, l * 0.07, w * 0.34); // hatch
  drawBoatPart("#a8764a", -l * 0.38, -w * 0.22, l * 0.22, w * 0.44); // back seats
  // The sail is rolled up along the boom, and the mast points straight up at us.
  drawBoatPart(color, -l * 0.34, -0.17, l * 0.48, 0.34);
  pen.strokeStyle = "rgba(40, 50, 58, 0.7)"; // ropes
  pen.lineWidth = 0.05;
  pen.beginPath();
  pen.moveTo(l * 0.48, 0);
  pen.lineTo(l * 0.14, 0);
  pen.moveTo(l * 0.14, -w * 0.44);
  pen.lineTo(l * 0.14, w * 0.44);
  pen.stroke();
  pen.fillStyle = "#39424a";
  pen.beginPath();
  pen.arc(l * 0.14, 0, 0.2, 0, Math.PI * 2);
  pen.fill();
}

function drawFishingBoat(l, w, color) {
  drawHull(l, w, color, "#c8b58f");
  drawBoatPart("#f4f4ef", l * 0.02, -w * 0.3, l * 0.24, w * 0.6); // cabin
  drawBoatPart("#1c2830", l * 0.2, -w * 0.26, l * 0.05, w * 0.52); // window
  drawBoatPart("#6b7378", -l * 0.24, -w * 0.18, l * 0.18, w * 0.36); // fish hold
  drawBoatPart("#e0792e", -l * 0.42, -w * 0.28, l * 0.1, w * 0.56); // nets
  pen.strokeStyle = "#dfe3e4"; // fishing poles
  pen.lineWidth = 0.12;
  pen.beginPath();
  for (const side of [-1, 1]) {
    pen.moveTo(l * 0.02, side * w * 0.2);
    pen.lineTo(-l * 0.36, side * w * 0.42);
  }
  pen.stroke();
}

function drawYacht(l, w, color) {
  drawHull(l, w, "#f7f7f3", "#d9c29a");
  drawBoatPart("#ffffff", -l * 0.3, -w * 0.34, l * 0.52, w * 0.68);
  drawBoatPart("#1c2830", l * 0.12, -w * 0.3, l * 0.07, w * 0.6); // front window
  drawBoatPart(color, -l * 0.24, -w * 0.24, l * 0.3, w * 0.48); // top deck
  drawBoatPart("#f4f4ef", -l * 0.18, -w * 0.15, l * 0.06, w * 0.3);
}
