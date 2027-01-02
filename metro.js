// This file runs the Metro, an underground train. (The real Nanaimo doesn't have one!)
// Walk up to a station, press E and choose where to go. If the police are after you, you'll lose them,
// but every station shuts down when you have 5 stars.

// ---------- Settings: change these numbers and see what happens! ----------

const RIDE_TIME = 4;          // how many seconds a ride takes
const STATION_DISTANCE = 4.5; // how close you must be to go in, in metres
const METRO_LEAD = 15;        // you can't go in when an officer on foot is closer than this, in metres
const SHUTDOWN_STARS = 5;     // stations are closed when you have this many stars
const SIGN_TIME = 3;          // how many seconds the shutdown sign stays up
const TOO_CLOSE = "They're right behind me! I need to lose them first!";
const LOST_THEM = "Ha! Lost them!";

// x and y are the middle of the stairs, and "angle" is the way they face: toward the street.
// To add a station, add a line here. It gets its own stairs, sign and menu button.
const METRO_STOPS = [
  { name: "Downtown", x: 307.5, y: 33.9, angle: 2.78 },        // the park beside the Bastion
  { name: "University", x: -1972, y: 944, angle: 0.87 },       // Fourth Street
  { name: "Hospital", x: -2220.5, y: -1746.5, angle: -1.88 },  // Dufferin Crescent
  { name: "Departure Bay", x: -2189.5, y: -4255.5, angle: 0.28 }, // beside the Lamplight Corner Store
  { name: "Hammond Bay", x: -2790, y: -7121, angle: 1.6 },     // by the pub's parking lot, Hammond Bay Road
  { name: "Dover", x: -6699.6, y: -7589.9, angle: -0.07 },     // beside the high school, McGirr Road
  { name: "Woodgroove", x: -7894, y: -7458, angle: 1.55 },     // Aulds Road
];

const metroPage = document.getElementById("menu-metro");
const metroList = document.getElementById("metro-list");
const metroSign = document.getElementById("metro-sign");

let trip = null;              // the trip you're on: { stop, time, escaped }, or null
let signTime = 0;             // counts down while the shutdown sign is up

// ---------- Finding a station ----------

function distanceToStop(stop) {
  return Math.hypot(stop.x - player.x, stop.y - player.y);
}

function nearestStop() {
  return METRO_STOPS.reduce((best, stop) => (distanceToStop(stop) < distanceToStop(best) ? stop : best));
}

// Which station could the player walk into right now? The answer is null if there isn't one.
// "vehicle" is what they could get into instead. Whichever is closer wins.
function stopHere(vehicle) {
  if (!player.onFoot) return null;
  const stop = nearestStop();
  const distance = distanceToStop(stop);
  if (distance > STATION_DISTANCE) return null;
  const toStairs = Math.max(0, distance - 2); // the edge of the stairs, not the middle
  if (vehicle && distanceToVehicle(vehicle, player.x, player.y) < toStairs) return null;
  return stop;
}

// Is this vehicle touching a station? Vehicles bump off the edge of the plaza, but people can walk in.
function hitsStation(vehicle) {
  if (vehicle.length < 1) return false; // It's a person.
  return METRO_STOPS.some(function (stop) {
    if (Math.hypot(stop.x - vehicle.x, stop.y - vehicle.y) > vehicle.length / 2 + 8) return false;
    // The plaza reaches a little farther behind the stairs than in front.
    const plaza = {
      x: stop.x - Math.cos(stop.angle) * 0.3,
      y: stop.y - Math.sin(stop.angle) * 0.3,
      angle: stop.angle,
      length: 8.2,
      width: 6.2,
    };
    return vehiclesTouch(vehicle, plaza);
  });
}

// ---------- Going in ----------

// walking.js calls this when the player presses E at a station.
function enterStation(here) {
  if (wantedLevel >= SHUTDOWN_STARS) {
    signTime = SIGN_TIME;
    playBuzzer(); // sound.js
    return;
  }
  if (isChasing() && officerIsWithin(METRO_LEAD)) {
    say(TOO_CLOSE); // boats.js
    return;
  }
  // Make a button for each station.
  metroList.replaceChildren();
  let first = null;
  for (const stop of METRO_STOPS) {
    const button = document.createElement("button");
    button.textContent = stop === here ? stop.name + " (you are here)" : stop.name;
    button.disabled = stop === here;
    button.addEventListener("click", () => takeMetro(stop));
    metroList.append(button);
    if (!first && stop !== here) first = button;
  }
  openMenu(); // menu.js pauses the game
  showMetroPage();
  first.focus();
}

function takeMetro(stop) {
  closeMenu();
  const escaped = isChasing();
  // Move there right away. The screen is dark, so nobody sees the new streets filling up.
  player.x = stop.x + Math.cos(stop.angle) * 3;
  player.y = stop.y + Math.sin(stop.angle) * 3;
  player.angle = stop.angle;
  player.speed = 0;
  player.heading = null;
  updateNear();
  resetTraffic(); // This also ends the chase.
  calmTime = 5;
  trip = { stop, time: RIDE_TIME, escaped };
  playTrain(RIDE_TIME); // sound.js
}

// ---------- Every moment ----------

// game.js calls this instead of walking, while you're on the train.
function updateRide(time) {
  updateSound(0, false, false, false);
  streetBox.textContent = "Metro";
  speedBox.textContent = "On the train";
  trip.time -= time;
  if (trip.time > 0) return;
  if (trip.escaped) say(LOST_THEM);
  trip = null;
}

// game.js calls this about 60 times a second.
function updateMetro(time) {
  signTime = Math.max(0, signTime - time);
  metroSign.hidden = signTime === 0 || isGameOver();
}

// ---------- Drawing ----------

// On the ground: a tiled plaza, flowers, and stairs going down into the light of the station.
function drawMetroStops() {
  for (const stop of METRO_STOPS) {
    if (distanceOffScreen(stop.x, stop.y) > 12) continue;
    pen.save();
    pen.translate(stop.x, stop.y);
    pen.rotate(stop.angle); // From here on, x points at the street.

    // The plaza, with a blue edge and a pattern of tiles.
    pen.fillStyle = "#1d4fa8";
    pen.beginPath();
    pen.roundRect(-4.4, -3.1, 8.2, 6.2, 0.9);
    pen.fill();
    pen.fillStyle = "#e4dfd2";
    pen.beginPath();
    pen.roundRect(-4.15, -2.85, 7.7, 5.7, 0.7);
    pen.fill();
    pen.fillStyle = "#d1cabb";
    for (let column = 0; column < 7; column++) {
      for (let row = 0; row < 5; row++) {
        if ((column + row) % 2 === 0) pen.fillRect(-3.85 + column * 1.02, -2.55 + row * 1.02, 1.02, 1.02);
      }
    }

    // A planter full of flowers on each side.
    for (const side of [-1, 1]) {
      pen.fillStyle = "#7d6a55";
      pen.beginPath();
      pen.roundRect(-2.6, side * 2.35 - 0.4, 4.2, 0.8, 0.25);
      pen.fill();
      pen.fillStyle = "#4f8a46";
      pen.beginPath();
      pen.roundRect(-2.45, side * 2.35 - 0.27, 3.9, 0.54, 0.2);
      pen.fill();
      const colors = ["#f06a8a", "#ffd23c", "#ffffff"];
      for (let i = 0; i < 9; i++) dot(pen, -2.2 + i * 0.43, side * 2.35 + (i % 2 ? 0.1 : -0.1), 0.14, colors[i % 3]); // trees.js
    }

    // The stairs. Warm light shines up from the platform at the bottom.
    pen.fillStyle = "#3a4046";
    pen.fillRect(-2.5, -1.65, 5, 3.3);
    const steps = 9;
    for (let i = 0; i < steps; i++) {
      const up = i / (steps - 1); // 0 is the bottom step and 1 is the top one
      pen.fillStyle = "rgb(" + Math.round(120 + up * 70) + ", " + Math.round(88 + up * 106) + ", " + Math.round(44 + up * 150) + ")";
      pen.fillRect(-2.3 + (i * 4.8) / steps, -1.4, 4.8 / steps - 0.1, 2.8);
    }
    // A bumpy yellow strip warns you about the top step.
    pen.fillStyle = "#e5c14b";
    pen.fillRect(2.55, -1.5, 0.4, 3);

    // Brass handrails: one on each side and one down the middle.
    pen.strokeStyle = "#c99a3a";
    pen.lineWidth = 0.16;
    pen.lineCap = "round";
    pen.beginPath();
    for (const y of [-1.5, 0, 1.5]) {
      pen.moveTo(-2.3, y);
      pen.lineTo(2.5, y);
    }
    pen.stroke();
    pen.restore();
  }
}

// Above the ground: the glass roof, the lamps and the sign. They're drawn after people and trees, so they're on top.
function drawMetroSigns() {
  for (const stop of METRO_STOPS) {
    if (distanceOffScreen(stop.x, stop.y) > 20) continue;
    pen.save();
    pen.translate(stop.x, stop.y);
    pen.rotate(stop.angle);

    // A glass roof covers the bottom of the stairs, with a rounded front.
    pen.beginPath();
    pen.moveTo(-2.9, -1.9);
    pen.lineTo(0, -1.9);
    pen.quadraticCurveTo(1.5, 0, 0, 1.9);
    pen.lineTo(-2.9, 1.9);
    pen.closePath();
    pen.fillStyle = "rgba(150, 208, 232, 0.5)";
    pen.fill();
    pen.strokeStyle = "#f4f7f8";
    pen.lineWidth = 0.22;
    pen.lineJoin = "round";
    pen.stroke();
    pen.lineWidth = 0.1;
    pen.beginPath();
    for (const x of [-2.1, -1.3, -0.5]) {
      pen.moveTo(x, -1.9);
      pen.lineTo(x, 1.9);
    }
    pen.moveTo(-2.9, 0);
    pen.lineTo(0.75, 0);
    pen.stroke();
    // The sun shining on the glass.
    pen.strokeStyle = "rgba(255, 255, 255, 0.65)";
    pen.lineWidth = 0.28;
    pen.beginPath();
    pen.moveTo(-2.4, -0.4);
    pen.lineTo(-1.4, -1.5);
    pen.stroke();

    // A glowing lamp on each side of the way in.
    for (const side of [-1, 1]) {
      dot(pen, 2.75, side * 2.3, 0.85, "rgba(255, 226, 140, 0.3)");
      dot(pen, 2.75, side * 2.3, 0.36, "#2b3238");
      dot(pen, 2.75, side * 2.3, 0.25, "#fff1bf");
    }
    pen.restore();

    // The sign isn't turned, so you can always read it.
    const x = stop.x - Math.cos(stop.angle) * 4;
    const y = stop.y - Math.sin(stop.angle) * 4;
    dot(pen, x + 0.25, y + 0.35, 1.85, "rgba(20, 30, 35, 0.3)"); // its shadow
    dot(pen, x, y, 1.85, "#e5c14b");
    dot(pen, x, y, 1.65, "white");
    dot(pen, x, y, 1.45, "#1d4fa8");
    pen.fillStyle = "white";
    pen.font = "bold 2px system-ui, sans-serif";
    pen.textAlign = "center";
    pen.textBaseline = "middle";
    pen.fillText("M", x, y + 0.1);
    pen.textBaseline = "alphabetic";

    pen.font = "bold 1.7px system-ui, sans-serif";
    pen.lineWidth = 0.5;
    pen.strokeStyle = "#1f2d28";
    const below = Math.sin(stop.angle) < 0 ? 3.7 : -2.4; // on the side away from the stairs
    pen.strokeText(stop.name + " Metro", x, y + below);
    pen.fillText(stop.name + " Metro", x, y + below);
  }
}

// A blue square with a white M. "brush" is the pen to draw with, and "size" is half the width.
function drawM(brush, x, y, size) {
  brush.fillStyle = "#1d4fa8";
  brush.strokeStyle = "white";
  brush.lineWidth = size * 0.2;
  brush.beginPath();
  brush.roundRect(x - size, y - size, size * 2, size * 2, size * 0.35);
  brush.fill();
  brush.stroke();
  brush.fillStyle = "white";
  brush.font = "bold " + size * 1.5 + "px system-ui, sans-serif";
  brush.textAlign = "center";
  brush.textBaseline = "middle";
  brush.fillText("M", x, y + size * 0.08);
  brush.textBaseline = "alphabetic";
}

// The mini-map marks the closest station. If it's too far away, its mark waits at the edge.
function drawMetroOnMiniMap() {
  const stop = nearestStop();
  const scale = MINI_SIZE / MINI_RANGE;
  const middle = MINI_SIZE / 2;
  const edge = middle - 12;
  const x = middle + Math.max(-edge, Math.min(edge, (stop.x - player.x) * scale));
  const y = middle + Math.max(-edge, Math.min(edge, (stop.y - player.y) * scale));
  drawM(miniPen, x, y, 9);
}

// A dark tunnel, with lights rushing past the window.
function drawRide() {
  if (!trip) return;
  const { width, height } = canvas;
  const gone = RIDE_TIME - trip.time;
  pen.save();
  pen.setTransform(1, 0, 0, 1, 0, 0);
  pen.globalAlpha = Math.min(1, trip.time / 0.5); // It fades out as you arrive.
  pen.fillStyle = "#0b1014";
  pen.fillRect(0, 0, width, height);
  pen.fillStyle = "#f4d58a";
  for (let i = 0; i < 6; i++) {
    const x = width - ((gone * width * 0.9 + (i * width) / 5) % (width * 1.2));
    pen.fillRect(x, height * 0.3, width * 0.07, 8);
    pen.fillRect(x, height * 0.7, width * 0.07, 8);
  }
  pen.textAlign = "center";
  pen.fillStyle = "white";
  pen.font = "24px system-ui, sans-serif";
  pen.fillText("Next stop", width / 2, height / 2 - 40);
  pen.font = "bold 64px system-ui, sans-serif";
  pen.fillText(trip.stop.name, width / 2, height / 2 + 30);
  pen.restore();
}
