// This file runs the driving game. The map comes from map.js.
// Distances are in metres. x goes east, and y goes south.

// ---------- Settings: change these numbers and see what happens! ----------

const TOP_SPEED = 55.56;      // metres per second (55.56 is about 200 km/h)
const OFF_ROAD_SPEED = 9;     // top speed on grass
const REVERSE_SPEED = 8;
const ACCELERATION = 11;
const BRAKING = 26;
const TURNING = 2.6;          // how sharply the car steers
const ZOOM_SLOW = 12;         // how many pixels wide one metre is when you drive slowly (bigger is closer)
const ZOOM_WALK = 18;         // the same, but when you're on foot
const ZOOM_FAST = 8;          // the zoom at top speed
const ZOOM_SPEED = 27.78;     // the view starts to widen above this speed (27.78 is 100 km/h)
const ZOOM_BOAT_SPEED = 11.11; // the same, but for speedboats (11.11 is 40 km/h)
const ZOOM_GLIDE = 1.5;       // how quickly the view changes (bigger is quicker)
const CAR_COLOR = "#e0312f";
const MINI_SIZE = 220;        // how many pixels wide the mini-map is
const MINI_RANGE = 2000;      // how many metres of the city it shows

// ---------- Setup ----------

const canvas = document.getElementById("game");
const pen = canvas.getContext("2d");
const streetBox = document.getElementById("street");
const speedBox = document.getElementById("speed");

const redCar = { x: START.x, y: START.y, angle: START.angle, speed: 0, length: 4.6, width: 2, color: CAR_COLOR };

// Whatever you control right now. It's a vehicle, or a person when you're on foot (see walking.js).
let player = redCar;

// The last safe place on a road. The car returns here if it falls in the water.
let safe = { x: START.x, y: START.y, angle: START.angle };
let splashTime = 0;

// The zoom changes with your speed. Traffic and the nearby list always use the widest view,
// so nothing pops into sight when the view gets wider.
let zoom = ZOOM_SLOW;
const WIDEST_ZOOM = Math.min(ZOOM_SLOW, ZOOM_FAST);

// Make the canvas fill the window.
function resize() {
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
}
window.addEventListener("resize", resize);
resize();

// Work out a box around each shape, so we can quickly skip shapes that are far away.
function addBox(shape) {
  shape.left = shape.top = Infinity;
  shape.right = shape.bottom = -Infinity;
  for (let i = 0; i < shape.p.length; i += 2) {
    shape.left = Math.min(shape.left, shape.p[i]);
    shape.right = Math.max(shape.right, shape.p[i]);
    shape.top = Math.min(shape.top, shape.p[i + 1]);
    shape.bottom = Math.max(shape.bottom, shape.p[i + 1]);
  }
}
buildGasStations(); // fuel.js
for (const name in MAP) {
  if (name !== "bounds") {
    MAP[name].forEach(addBox);
  }
}

nameStations(); // stations.js

// Building outlines join back to where they started.
for (const building of MAP.buildings) {
  building.closed = true;
}

// Draw small roads first, so big roads go on top.
MAP.roads.sort(function (a, b) {
  return a.w - b.w;
});

// ---------- What's near the car ----------

// The map has thousands of shapes, which is too many to check 60 times a second.
// So we keep a short list of what's near the car, and update it as the car moves.
let near = {};
let listX;
let listY;

function updateNear() {
  // Reach a bit past the edge of the screen, so nothing pops into view.
  const reach = Math.max(canvas.width, canvas.height) / 2 / WIDEST_ZOOM + 120;
  for (const name in MAP) {
    if (name !== "bounds") {
      near[name] = MAP[name].filter(function (shape) {
        return shape.right > player.x - reach && shape.left < player.x + reach &&
          shape.bottom > player.y - reach && shape.top < player.y + reach;
      });
    }
  }
  near.sidewalks = findSidewalks(near.roads); // sidewalks.js
  near.crosswalks = crosswalks.filter((crosswalk) => Math.hypot(crosswalk.x - player.x, crosswalk.y - player.y) < reach * 1.5);
  near.crossings = crossings.filter((crossing) => near.crosswalks.includes(crossing.crosswalks[0]));
  listX = player.x;
  listY = player.y;
}
setUpCrosswalks(); // crosswalks.js
setUpBoats(); // boats.js
setUpDockLamps(); // citylights.js
updateNear();
window.addEventListener("resize", updateNear);

// ---------- Keyboard ----------

// Remember which keys are being held down.
let keys = {};

window.addEventListener("keydown", function (event) {
  // Leave browser shortcuts such as Cmd+R alone.
  if (event.metaKey || event.ctrlKey || event.altKey) return;
  if (event.code === "Escape") {
    if (!event.repeat) toggleMenu();
    return;
  }
  if (menuOpen) return; // The menu's buttons use the keyboard while it's open.
  startSound();
  keys[event.code] = true;
  if (event.code.startsWith("Arrow") || event.code === "Space") {
    event.preventDefault(); // Stop the page from scrolling.
  }
  if (event.code === "KeyR") {
    startOver(START);
  }
  if (event.code === "KeyE" && !event.repeat) {
    getInOrOut();
  }
  if (event.code === "KeyL" && !event.repeat) {
    toggleLights(); // emergency.js
  }
  if (event.code === "KeyT" && !event.repeat) {
    toggleTaxiJob(); // taxis.js
  }
  if (event.code === "KeyN" && !event.repeat) {
    skipHours(); // daynight.js
  }
  if (event.code === "KeyM" && !event.repeat) {
    toggleMute();
  }
});
window.addEventListener("keyup", function (event) {
  keys[event.code] = false;
});
window.addEventListener("blur", function () {
  keys = {};
  pointer.held = false;
});

// Is the player in something with a horn? (Rowboats don't have one.)
function canUseHorn() {
  if (player.onFoot || player.isWreck || splashTime > 0 || isGameOver()) return false;
  return !player.isBoat || isInSpeedboat();
}

// ---------- Mouse or trackpad ----------

// On foot, hold the button down to walk toward the pointer (see walking.js).
const pointer = { held: false, x: 0, y: 0 };

function movePointer(event) {
  pointer.x = event.clientX;
  pointer.y = event.clientY;
}

canvas.addEventListener("pointerdown", function (event) {
  if (menuOpen || event.button !== 0) return; // 0 is the main button
  startSound();
  canvas.setPointerCapture(event.pointerId); // so we notice if it's let go outside the window
  pointer.held = true;
  movePointer(event);
});
canvas.addEventListener("pointermove", movePointer);
for (const name of ["pointerup", "pointercancel"]) {
  canvas.addEventListener(name, function () {
    pointer.held = false;
  });
}

function putCar(place) {
  player.x = place.x;
  player.y = place.y;
  player.angle = place.angle;
  player.speed = 0;
  updateNear();
  resetTraffic();
}

// ---------- Questions about the map ----------

// Is the point (x, y) inside this shape?
function isInside(shape, x, y) {
  if (x < shape.left || x > shape.right || y < shape.top || y > shape.bottom) return false;
  const p = shape.p;
  let inside = false;
  let j = p.length - 2;
  for (let i = 0; i < p.length; i += 2) {
    const crosses = p[i + 1] > y !== p[j + 1] > y;
    if (crosses && x < ((p[j] - p[i]) * (y - p[i + 1])) / (p[j + 1] - p[i + 1]) + p[i]) {
      inside = !inside;
    }
    j = i;
  }
  return inside;
}

function isInsideAny(shapes, x, y) {
  return shapes.some(function (shape) {
    return isInside(shape, x, y);
  });
}

// How far is the point (x, y) from this line?
function distanceToLine(shape, x, y) {
  const p = shape.p;
  let nearest = Infinity;
  for (let i = 0; i < p.length - 2; i += 2) {
    const dx = p[i + 2] - p[i];
    const dy = p[i + 3] - p[i + 1];
    let t = ((x - p[i]) * dx + (y - p[i + 1]) * dy) / (dx * dx + dy * dy || 1);
    t = Math.max(0, Math.min(1, t));
    nearest = Math.min(nearest, Math.hypot(x - p[i] - t * dx, y - p[i + 1] - t * dy));
  }
  return nearest;
}

// Find the road under the point (x, y). Roads with names win.
function findRoad(x, y) {
  let found = null;
  for (const road of near.roads) {
    const reach = road.w / 2 + 1;
    if (x < road.left - reach || x > road.right + reach) continue;
    if (y < road.top - reach || y > road.bottom + reach) continue;
    if (distanceToLine(road, x, y) < reach && (!found || road.name)) {
      found = road;
    }
  }
  return found;
}

function isOnPier(x, y) {
  return near.piers.some(function (pier) {
    if (pier.closed) return isInside(pier, x, y);
    if (x < pier.left - 2 || x > pier.right + 2 || y < pier.top - 2 || y > pier.bottom + 2) return false;
    return distanceToLine(pier, x, y) < 1.5;
  });
}

function isWater(x, y) {
  return !isInsideAny(near.land, x, y) || isInsideAny(near.water, x, y);
}

// Is any part of this vehicle touching a building or the edge of the map?
function hasCrashed(vehicle) {
  return countCrashes(vehicle) > 0;
}

// We check six points around the vehicle. How many are touching something?
function countCrashes(vehicle) {
  let count = concrete.filter((block) => vehiclesTouch(block, vehicle)).length; // barriers.js
  if (hitsStation(vehicle)) count = count + 1; // metro.js
  // Skip the buildings that are too far away to touch.
  const reach = vehicle.length;
  const buildings = near.buildings.filter(function (b) {
    return b.right > vehicle.x - reach && b.left < vehicle.x + reach && b.bottom > vehicle.y - reach && b.top < vehicle.y + reach;
  });
  const cos = Math.cos(vehicle.angle);
  const sin = Math.sin(vehicle.angle);
  for (const along of [-0.5, 0, 0.5]) {
    for (const across of [-0.5, 0.5]) {
      const x = vehicle.x + cos * along * vehicle.length - sin * across * vehicle.width;
      const y = vehicle.y + sin * along * vehicle.length + cos * across * vehicle.width;
      const offMap = x < MAP.bounds.minX || x > MAP.bounds.maxX || y < MAP.bounds.minY || y > MAP.bounds.maxY;
      if (offMap || isInsideAny(buildings, x, y)) count = count + 1;
    }
  }
  return count;
}

// ---------- Moving the car ----------

// Move a number toward a target without going past it.
function moveToward(value, target, amount) {
  if (value < target) return Math.min(value + amount, target);
  return Math.max(value - amount, target);
}

// Close in at slow speeds, and further out as you go faster.
function updateZoom(time) {
  // Speedboats are slower than cars, so their view starts to widen sooner.
  const isSpeedboat = isInSpeedboat(); // fuel.js
  const start = isSpeedboat ? ZOOM_BOAT_SPEED : ZOOM_SPEED;
  const top = isSpeedboat ? SPEEDBOAT_SPEED : TOP_SPEED;
  // 0 means slow, 1 means top speed, and 0.5 is halfway between.
  const howFast = Math.max(0, Math.min(1, (Math.abs(player.speed) - start) / (top - start)));
  const target = player.onFoot ? ZOOM_WALK : ZOOM_SLOW + (ZOOM_FAST - ZOOM_SLOW) * howFast;
  // Glide toward the target, so the view doesn't jump when you crash.
  zoom += (target - zoom) * (1 - Math.exp(-ZOOM_GLIDE * time));
}

// "time" is how many seconds have passed since the last picture.
function update(time) {
  updateZoom(time);

  if (splashTime > 0) {
    splashTime -= time;
    updateSound(0, false, false, false);
    if (splashTime <= 0) swimFromCar(); // swimming.js
    return;
  }

  // After the "BUSTED!" screen, start again outside the closest police station (see stations.js).
  if (bustedTime > 0) {
    bustedTime -= time;
    updateSound(0, false, false, false);
    speedBox.textContent = "0 km/h";
    if (bustedTime <= 0) startOver(nearestStation(player));
    return;
  }

  // After the "COOKED!" screen, start again at the Bastion (see damage.js).
  if (cookedTime > 0) {
    cookedTime -= time;
    updateSound(0, false, false, false);
    speedBox.textContent = "0 km/h";
    if (cookedTime <= 0) startOver(START);
    return;
  }

  // On the Metro, there's nothing to do but wait.
  if (trip) {
    updateRide(time); // metro.js
    return;
  }

  // Update the nearby list after every 100 metres of driving.
  if (Math.hypot(player.x - listX, player.y - listY) > 100) {
    updateNear();
  }

  if (player.onFoot) {
    updateWalking(time);
    return;
  }
  if (player.isBoat) {
    driveBoat(time); // boats.js
    return;
  }

  const road = findRoad(player.x, player.y);
  const smooth = road || isInsideAny(near.parking, player.x, player.y) || isOnPier(player.x, player.y);
  const fastest = canRam(player) ? TRUCK_TOP_SPEED : TOP_SPEED; // big trucks are slower (see ramming.js)
  const topSpeed = smooth ? fastest * damagedSpeed(player) : OFF_ROAD_SPEED;

  const up = keys.ArrowUp || keys.KeyW;
  const down = keys.ArrowDown || keys.KeyS;
  const left = keys.ArrowLeft || keys.KeyA;
  const right = keys.ArrowRight || keys.KeyD;

  // Speed up, slow down or coast.
  if (keys.Space) {
    player.speed = moveToward(player.speed, 0, BRAKING * time);
  } else if (up) {
    player.speed = moveToward(player.speed, topSpeed, (player.speed < 0 || player.speed > topSpeed ? BRAKING : ACCELERATION) * time);
  } else if (down) {
    player.speed = moveToward(player.speed, -REVERSE_SPEED, (player.speed > 0 ? BRAKING : ACCELERATION) * time);
  } else {
    player.speed = moveToward(player.speed, 0, (player.speed > topSpeed ? BRAKING : 5) * time);
  }

  slowInWire(time); // barriers.js

  // Remember where we were, in case we hit something.
  const before = { x: player.x, y: player.y, angle: player.angle };
  // If we're already overlapping something, let the player drive out of it.
  const overlapping = allVehicles().filter((vehicle) => vehiclesTouch(vehicle, player));
  const crashesBefore = countCrashes(player);

  // The car can only turn while it's moving.
  const grip = Math.max(-1, Math.min(1, player.speed / 8));
  if (left) player.angle -= TURNING * grip * time;
  if (right) player.angle += TURNING * grip * time;

  player.x += Math.cos(player.angle) * player.speed * time;
  player.y += Math.sin(player.angle) * player.speed * time;

  // Big trucks push other vehicles out of the way (see ramming.js). Everything else stops when it hits one.
  const hitVehicle = canRam(player) ? ramThrough(overlapping, time) : findHitVehicle(overlapping);
  if (responders.includes(hitVehicle)) {
    bumpResponder(hitVehicle);
  } else if (hitVehicle && !parked.includes(hitVehicle)) {
    hitVehicle.stunned = 2;
    ramVehicle(hitVehicle);
    honk(hitVehicle);
  }

  if (countCrashes(player) > crashesBefore || hitVehicle) {
    playCrash(Math.abs(player.speed));
    damagePlayer(player.speed, hitVehicle);
    if (hitVehicle) damageOther(hitVehicle, player.speed, player);
    if (hitVehicle && !canRam(player)) smallShove(hitVehicle, { ...player, ...before }, player.speed); // ramming.js
    // Go back to where we were and bounce a little.
    player.x = before.x;
    player.y = before.y;
    player.angle = before.angle;
    player.speed = player.speed * -0.3;
  } else if (isWater(player.x, player.y) && !findRoad(player.x, player.y) && !isOnPier(player.x, player.y)) {
    playSplash();
    splashTime = 1.5;
    player.speed = 0;
  } else if (road) {
    safe = before;
  }

  dodgePlayer(); // people.js moves anyone on foot out of the way

  // The tires screech on pavement when the car brakes hard or turns at high speed.
  const braking = (keys.Space && Math.abs(player.speed) > 5) || (down && player.speed > 5);
  player.braking = keys.Space || (down && player.speed > 0);
  const turningFast = (left || right) && player.speed > 18;
  updateSound(player.speed, up || down, smooth && (braking || turningFast), true, engineRoughness());

  streetBox.textContent = road && road.name ? road.name : "Nanaimo";
  speedBox.textContent = Math.round(Math.abs(player.speed) * 3.6) + " km/h";
  if (player.hits > 0) speedBox.textContent += " · Damage " + player.hits + "/" + MOST_HITS;
}

// ---------- Drawing ----------

// Trace a shape with the pen. Closed shapes join back to where they started.
function trace(shape, closed) {
  pen.beginPath();
  for (let i = 0; i < shape.p.length; i += 2) {
    pen.lineTo(shape.p[i], shape.p[i + 1]);
  }
  if (closed) pen.closePath();
}

function draw() {
  // How much of the map fits on the screen, in metres from the car?
  const halfWidth = canvas.width / 2 / zoom;
  const halfHeight = canvas.height / 2 / zoom;

  function visible(shapes) {
    return shapes.filter(function (s) {
      return s.right > player.x - halfWidth - 10 && s.left < player.x + halfWidth + 10 &&
        s.bottom > player.y - halfHeight - 10 && s.top < player.y + halfHeight + 10;
    });
  }
  function fill(shapes, color) {
    pen.fillStyle = color;
    for (const shape of visible(shapes)) {
      trace(shape, true);
      pen.fill();
    }
  }
  function stroke(shapes, color, width) {
    pen.strokeStyle = color;
    for (const shape of visible(shapes)) {
      pen.lineWidth = width || shape.w;
      trace(shape, shape.closed);
      pen.stroke();
    }
  }

  // Start with water everywhere, then draw the city on top.
  pen.setTransform(1, 0, 0, 1, 0, 0);
  pen.fillStyle = "#2f6f8f";
  pen.fillRect(0, 0, canvas.width, canvas.height);

  // Move the map so the car is in the middle of the screen.
  const shake = screenShake(); // damage.js
  pen.setTransform(zoom, 0, 0, zoom, canvas.width / 2 - (player.x + shake.x) * zoom, canvas.height / 2 - (player.y + shake.y) * zoom);
  pen.lineCap = "round";
  pen.lineJoin = "round";

  drawWaves(halfWidth, halfHeight); // waves.js
  fill(near.land, "#a9b98d");
  fill(near.parks, "#7fa765");
  drawWash(halfWidth, halfHeight);
  fill(near.water, "#2f6f8f");
  fill(near.parking, "#8b8f91");
  fill(near.piers.filter(function (pier) { return pier.closed; }), "#a58a68");
  drawBoats(); // boats.js
  stroke(near.piers, "#a58a68", 3);
  stroke(near.paths, "#d3c9b0", 1.5);
  stroke(near.rails, "#5d4a3c", 1.5);

  drawSidewalks(visible(near.sidewalks)); // sidewalks.js

  // Roads: a light edge first, then the pavement, then the painted lines.
  const roads = visible(near.roads);
  for (const road of roads) {
    pen.strokeStyle = "#cfcfc8";
    pen.lineWidth = road.w + 1.5;
    trace(road);
    pen.stroke();
  }
  stroke(roads, "#50555a");
  pen.setLineDash([3, 4]);
  pen.lineCap = "butt";
  // Yellow lines separate traffic going opposite ways. White lines separate lanes going the same way.
  stroke(roads.filter(function (road) { return road.w >= 9 && !road.one; }), "#e5c14b", 0.25);
  stroke(roads.filter(function (road) { return road.one && road.lanes === 2; }), "#e8ecee", 0.2);
  pen.setLineDash([]);

  drawCrosswalks(); // crosswalks.js
  drawStopLines();
  drawRepairSpots();
  drawDockLamps(); // citylights.js
  drawGasDocks(); // fuel.js
  drawMetroStops(); // metro.js
  drawTaxiStop(); // taxis.js
  drawBushes(); // trees.js
  drawBarriers(); // barriers.js
  drawTraffic();
  parked.forEach(drawVehicle);
  responders.forEach(drawVehicle);
  if (player.isBoat) drawBoat(player);
  else if (!player.onFoot && splashTime <= 0) drawVehicle(player);
  drawHoses(); // fires.js
  drawPeople();
  drawTrees(); // trees.js
  drawSmoke();

  const buildings = visible(near.buildings);
  drawRoofShadows(buildings); // roofs.js
  drawRoofs(buildings);

  drawLights();
  drawHelicopter(); // swat.js
  drawNight(); // daynight.js

  // Names of buildings and parks.
  pen.font = "bold 2.2px system-ui, sans-serif";
  pen.textAlign = "center";
  pen.lineWidth = 0.6;
  pen.strokeStyle = "#1f2d28";
  pen.fillStyle = "white";
  const stations = [];
  for (const place of visible(near.buildings.concat(near.parks))) {
    if (place.name) {
      const x = (place.left + place.right) / 2;
      const y = (place.top + place.bottom) / 2;
      pen.strokeText(place.name, x, y);
      pen.fillText(place.name, x, y);
    }
    if (place.name === POLICE_STATION) stations.push(place);
  }

  // The badge goes just above the police station's name.
  for (const station of stations) {
    drawBadge((station.left + station.right) / 2, (station.top + station.bottom) / 2 - 9, 5.5);
  }

  if (splashTime > 0) {
    pen.setTransform(1, 0, 0, 1, canvas.width / 2, canvas.height / 2);
    pen.font = "bold 64px system-ui, sans-serif";
    pen.fillText("SPLASH!", 0, -40);
  }
  drawMetroSigns(); // metro.js
  drawTaxiCall(); // taxis.js
  drawGuide();
  drawSpeech(); // boats.js
  drawRide(); // metro.js
  if (bustedTime > 0) drawBigMessage("BUSTED!", "Save it for the station, let's go!");
  if (cookedTime > 0) drawBigMessage("COOKED!", cookedMessage);
}

// A police badge: a gold star with a ball on each point, and a blue circle in the middle.
function drawBadge(x, y, size) {
  pen.save();
  pen.translate(x, y);
  pen.fillStyle = "#e5b93c";
  pen.strokeStyle = "#1f2d28";
  pen.lineWidth = size * 0.12;
  pen.beginPath();
  for (let i = 0; i < 14; i++) {
    const reach = i % 2 === 0 ? size : size * 0.55; // out to a point, then back in
    const angle = (i / 14) * Math.PI * 2 - Math.PI / 2;
    pen.lineTo(Math.cos(angle) * reach, Math.sin(angle) * reach);
  }
  pen.closePath();
  pen.stroke();
  pen.fill();
  for (let i = 0; i < 7; i++) {
    const angle = (i / 7) * Math.PI * 2 - Math.PI / 2;
    pen.beginPath();
    pen.arc(Math.cos(angle) * size, Math.sin(angle) * size, size * 0.13, 0, Math.PI * 2);
    pen.fill();
  }
  pen.beginPath();
  pen.arc(0, 0, size * 0.42, 0, Math.PI * 2);
  pen.fillStyle = "#1f3f7a";
  pen.fill();
  pen.fillStyle = "white";
  pen.font = "bold " + size * 0.2 + "px system-ui, sans-serif";
  pen.textAlign = "center";
  pen.textBaseline = "middle";
  pen.fillText("POLICE", 0, 0);
  pen.restore();
}

// A dark screen with big words, for when things go wrong.
function drawBigMessage(title, message) {
  pen.setTransform(1, 0, 0, 1, 0, 0);
  pen.fillStyle = "rgba(10, 16, 20, 0.7)";
  pen.fillRect(0, 0, canvas.width, canvas.height);
  pen.textAlign = "center";
  pen.fillStyle = "#ff4b3e";
  pen.font = "bold 96px system-ui, sans-serif";
  pen.fillText(title, canvas.width / 2, canvas.height / 2 - 20);
  pen.fillStyle = "white";
  pen.font = "24px system-ui, sans-serif";
  pen.fillText(message, canvas.width / 2, canvas.height / 2 + 32);
}

// ---------- The mini-map ----------

const mini = document.getElementById("minimap");
const miniPen = mini.getContext("2d");
mini.width = MINI_SIZE;
mini.height = MINI_SIZE;

// Draw the whole city once, on a hidden canvas. After that, we only copy the part we need.
const CITY_SCALE = 0.2; // pixels for each metre
const city = document.createElement("canvas");

function drawCity() {
  city.width = (MAP.bounds.maxX - MAP.bounds.minX) * CITY_SCALE;
  city.height = (MAP.bounds.maxY - MAP.bounds.minY) * CITY_SCALE;
  const cityPen = city.getContext("2d");
  cityPen.scale(CITY_SCALE, CITY_SCALE);
  cityPen.translate(-MAP.bounds.minX, -MAP.bounds.minY);

  function traceCity(shape) {
    cityPen.beginPath();
    for (let i = 0; i < shape.p.length; i += 2) {
      cityPen.lineTo(shape.p[i], shape.p[i + 1]);
    }
  }
  function fillCity(shapes, color) {
    cityPen.fillStyle = color;
    for (const shape of shapes) {
      traceCity(shape);
      cityPen.fill();
    }
  }

  fillCity([{ p: [-20000, -20000, 20000, -20000, 20000, 20000, -20000, 20000] }], "#2f6f8f");
  fillCity(MAP.land, "#dfe3d3");
  fillCity(MAP.parks, "#a9c994");
  fillCity(MAP.water, "#2f6f8f");

  // Skip tiny lanes, and draw big roads wider so they stand out.
  for (const road of MAP.roads) {
    if (road.w >= 9) {
      cityPen.strokeStyle = road.w >= 11 ? "#d9822b" : "#7d8488";
      cityPen.lineWidth = road.w >= 11 ? 32 : 14;
      traceCity(road);
      cityPen.stroke();
    }
  }
}
drawCity();

// Write N, E, S and W at the edges. The map never turns, so north is always at the top.
function drawCompass() {
  const middle = MINI_SIZE / 2;
  const edge = 14; // how far in from the edge the letters sit
  const letters = [
    ["N", middle, edge],
    ["E", MINI_SIZE - edge, middle],
    ["S", middle, MINI_SIZE - edge],
    ["W", edge, middle],
  ];
  miniPen.font = "bold 16px sans-serif";
  miniPen.textAlign = "center";
  miniPen.textBaseline = "middle";
  miniPen.lineJoin = "round";
  miniPen.lineWidth = 4;
  miniPen.strokeStyle = "#1f2d28"; // a dark outline, so the letters show up on any colour
  for (const [letter, x, y] of letters) {
    miniPen.fillStyle = letter === "N" ? "#ffd23c" : "white";
    miniPen.strokeText(letter, x, y);
    miniPen.fillText(letter, x, y);
  }
}

function drawMiniMap() {
  // Copy the part of the city around the car.
  const size = MINI_RANGE * CITY_SCALE;
  const x = (player.x - MAP.bounds.minX) * CITY_SCALE - size / 2;
  const y = (player.y - MAP.bounds.minY) * CITY_SCALE - size / 2;
  miniPen.fillStyle = "#39444a"; // shows past the edge of the map
  miniPen.fillRect(0, 0, MINI_SIZE, MINI_SIZE);
  miniPen.drawImage(city, x, y, size, size, 0, 0, MINI_SIZE, MINI_SIZE);

  drawCompass();
  drawGuideOnMiniMap();
  drawMetroOnMiniMap(); // metro.js
  drawGasOnMiniMap(); // fuel.js

  // Mark the vehicle you left behind. If it's too far away, the mark waits at the edge.
  if (player.onFoot && lastCar && parked.includes(lastCar)) {
    const scale = MINI_SIZE / MINI_RANGE;
    const edge = MINI_SIZE / 2 - 8;
    const markX = Math.max(-edge, Math.min(edge, (lastCar.x - player.x) * scale));
    const markY = Math.max(-edge, Math.min(edge, (lastCar.y - player.y) * scale));
    miniPen.fillStyle = "#ffd23c";
    miniPen.strokeStyle = "#1f2d28";
    miniPen.lineWidth = 2;
    miniPen.beginPath();
    miniPen.arc(MINI_SIZE / 2 + markX, MINI_SIZE / 2 + markY, 6, 0, Math.PI * 2);
    miniPen.fill();
    miniPen.stroke();
  }

  // Draw an arrow in the middle, pointing the way the car is facing.
  miniPen.save();
  miniPen.translate(MINI_SIZE / 2, MINI_SIZE / 2);
  miniPen.rotate(player.angle);
  miniPen.beginPath();
  miniPen.moveTo(11, 0);
  miniPen.lineTo(-8, 7);
  miniPen.lineTo(-4, 0);
  miniPen.lineTo(-8, -7);
  miniPen.closePath();
  miniPen.fillStyle = CAR_COLOR;
  miniPen.strokeStyle = "white";
  miniPen.lineWidth = 2;
  miniPen.stroke();
  miniPen.fill();
  miniPen.restore();
}

setUpShops(); // repairs.js

// ---------- The game loop ----------

// The browser calls this about 60 times a second: move a little, then draw.
let lastTime = performance.now();

function loop(now) {
  // Keep the time between 0 and 0.05 seconds, so the car never jumps after a pause.
  const time = Math.max(0, Math.min((now - lastTime) / 1000, 0.05));
  lastTime = now;
  if (!menuOpen) {
    update(time);
    updateLights(time);
    updateResponder(time);
    updateBarriers(time);
    updateSidewalks();
    updateBoats(time);
    updateSwimming(time);
    updateGas(time);
    updateMetro(time);
    updateHorn(keys.KeyH && canUseHorn()); // sound.js
    updateTraffic(time);
    updateShoved(time);
    updateParked(time);
    updatePeople(time);
    updateRescue(time);
    updateFires(time);
    updateDamage(time);
    updateTaxis(time);
    updateRepairs(time);
    updateWaves(time);
    updateHelicopter(time);
    updateClock(time); // daynight.js
  }
  draw();
  drawMiniMap();
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
