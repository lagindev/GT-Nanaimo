// This file runs the traffic lights. They're at real Nanaimo intersections from the map.

// ---------- Settings: change these numbers and see what happens! ----------

const GREEN_TIME = 12;        // seconds
const YELLOW_TIME = 3;
const ALL_RED_TIME = 2;       // everyone waits, so the intersection can clear

// ---------- Finding where vehicles stop ----------

// Each intersection is a circle. Wherever a road goes into the circle, there's a stop line.
// "group" is 0 for the main road and 1 for the cross street. They take turns being green.
const stopLines = [];

function findStopLines(signal) {
  for (const road of MAP.roads) {
    if (!road.kmh) continue;
    for (let i = 0; i < road.p.length / 2 - 1; i++) {
      addStopLine(signal, road, i, i + 1);
      if (!road.one) addStopLine(signal, road, i + 1, i);
    }
  }
}

function addStopLine(signal, road, from, to) {
  const x = road.p[from * 2];
  const y = road.p[from * 2 + 1];
  const endX = road.p[to * 2];
  const endY = road.p[to * 2 + 1];
  const startsOutside = Math.hypot(x - signal.p[0], y - signal.p[1]) > signal.r;
  const endsInside = Math.hypot(endX - signal.p[0], endY - signal.p[1]) <= signal.r;
  if (!startsOutside || !endsInside) return;

  // Halve the distance again and again until we find where the road meets the circle.
  let low = 0;
  let high = 1;
  for (let i = 0; i < 20; i++) {
    const middle = (low + high) / 2;
    const midX = x + (endX - x) * middle;
    const midY = y + (endY - y) * middle;
    if (Math.hypot(midX - signal.p[0], midY - signal.p[1]) > signal.r) low = middle;
    else high = middle;
  }
  const angle = Math.atan2(endY - y, endX - x);
  const onMainRoad = Math.abs(Math.cos(angle - signal.angle)) > 0.7;
  const line = {
    p: [x + (endX - x) * low, y + (endY - y) * low],
    share: low, // how far along this piece of road the line is, from 0 to 1
    angle: angle,
    group: onMainRoad ? 0 : 1,
    signal: signal,
    road: road,
  };
  stopLines.push(line);

  // Remember it on the road, so traffic.js can find it quickly.
  if (!road.stops) road.stops = {};
  road.stops[from + ">" + to] = line;
}

for (const signal of MAP.signals) {
  findStopLines(signal);
}

// ---------- Changing colours ----------

let lightClock = 0;

// game.js calls this about 60 times a second.
function updateLights(time) {
  lightClock += time;
}

const TURN_TIME = GREEN_TIME + YELLOW_TIME + ALL_RED_TIME; // how long each group's turn lasts

// How many seconds into its two turns is this intersection?
function signalTime(signal) {
  // Start each intersection at a different time, so they don't all change together.
  const offset = Math.abs(signal.p[0] + signal.p[1]) / 15;
  return (lightClock + offset) % (TURN_TIME * 2);
}

// How long until the traffic here gets a green light? The answer is 0 if it's green or yellow now.
// This works for crosswalks too (see crosswalks.js).
function secondsUntilGreen(line) {
  if (lightColor(line) !== "red") return 0;
  return (line.group * TURN_TIME - signalTime(line.signal) + TURN_TIME * 2) % (TURN_TIME * 2);
}

// What colour does this stop line see right now?
function lightColor(line) {
  const turn = TURN_TIME;
  const now = signalTime(line.signal);
  const group = now < turn ? 0 : 1;
  if (line.group !== group) return "red";
  const sinceGreen = now % turn;
  if (sinceGreen < GREEN_TIME) return "green";
  if (sinceGreen < GREEN_TIME + YELLOW_TIME) return "yellow";
  return "red";
}

// ---------- Drawing ----------

function visibleStopLines() {
  return stopLines.filter(function (line) {
    return distanceOffScreen(line.p[0], line.p[1]) < 15;
  });
}

// The side of the road this line covers, measured to the right of the road's centre.
function lineEdges(road) {
  return road.one ? [-road.w / 2, road.w / 2] : [0, road.w / 2];
}

// White stop lines are painted on the road, under the vehicles.
function drawStopLines() {
  pen.fillStyle = "#e8ecee";
  for (const line of visibleStopLines()) {
    const [left, right] = lineEdges(line.road);
    pen.save();
    pen.translate(line.p[0], line.p[1]);
    pen.rotate(line.angle);
    pen.fillRect(-0.3, left + 0.3, 0.6, right - left - 0.6);
    pen.restore();
  }
}

// The lights stand at the right-hand side of the road, above everything else.
function drawLights() {
  for (const line of visibleStopLines()) {
    const color = lightColor(line);
    const right = lineEdges(line.road)[1] + 1.2;
    pen.save();
    pen.translate(line.p[0] - Math.sin(line.angle) * right, line.p[1] + Math.cos(line.angle) * right);
    pen.fillStyle = "#14181b";
    pen.fillRect(-0.9, -2.3, 1.8, 4.6);
    drawLamp(-1.4, color === "red" ? "#ff3b30" : "#4a1a17");
    drawLamp(0, color === "yellow" ? "#ffcc00" : "#4a3f12");
    drawLamp(1.4, color === "green" ? "#34e06a" : "#12401f");
    pen.restore();
  }
}

function drawLamp(y, color) {
  pen.fillStyle = color;
  pen.beginPath();
  pen.arc(0, y, 0.6, 0, Math.PI * 2);
  pen.fill();
}
