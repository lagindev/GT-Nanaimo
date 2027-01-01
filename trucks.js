// This file has all the work vehicles you see in traffic: vans, trucks and buses.

// ---------- Settings: change these numbers and see what happens! ----------

// "chance" is how common each one is, compared with the others. Use 0 to remove one.
// "length" and "width" are in metres. Each vehicle gets one of its colors at random.
// "blast" is how many times bigger than normal its explosion is.
// "bigRoads" means it only appears on main roads, and "fitsSpot" means it can use a parking lot.
const WORK_VEHICLES = [
  { name: "van", chance: 5, length: 5.5, width: 2, fitsSpot: true, draw: drawVan, colors: ["#f2f2f0", "#6b4a2f", "#2d5f9e", "#d9b52c"] },
  { name: "pickup", chance: 5, length: 5.4, width: 2, fitsSpot: true, draw: drawPickup, colors: ["#f2f2f0", "#b5372c", "#2b2f33", "#e07b28"] },
  { name: "box truck", chance: 4, length: 8, width: 2.4, draw: drawBoxTruck, colors: ["#b5372c", "#2d5f9e", "#3f7d54", "#2b2f33", "#c9a227"] },
  { name: "flatbed", chance: 2, length: 8.5, width: 2.4, draw: drawFlatbed, colors: ["#2d5f9e", "#b5372c", "#f2f2f0"] },
  { name: "dump truck", chance: 2, length: 7.5, width: 2.5, draw: drawDumpTruck, colors: ["#e0a526", "#d9682b"] },
  { name: "garbage truck", chance: 2, length: 8.5, width: 2.5, draw: drawGarbageTruck, colors: ["#3f7d54", "#e4e8e8"] },
  { name: "cement mixer", chance: 2, length: 8.5, width: 2.5, draw: drawCementMixer, colors: ["#e4e8e8", "#b5372c", "#2d5f9e"] },
  { name: "fuel tanker", chance: 2, length: 10, width: 2.5, bigRoads: true, blast: 3, draw: drawTanker, colors: ["#b5372c", "#f2f2f0", "#2b2f33"] },
  { name: "logging truck", chance: 2, length: 11, width: 2.5, bigRoads: true, draw: drawLoggingTruck, colors: ["#b5372c", "#2d5f9e", "#3f7d54"] },
  { name: "bus", chance: 2, length: 11, width: 2.5, bigRoads: true, draw: drawBus, colors: ["#2f6fb0", "#2f8f86"] },
];
const BIG_ROAD = 9;           // roads at least this wide count as main roads, in metres
const VAN_LENGTH = 6;         // anything shorter than this has a normal car horn

// Pick a random kind of work vehicle. Common ones are picked more often.
function pickWorkVehicle(kinds) {
  let total = 0;
  for (const kind of kinds) total += kind.chance;
  let pick = Math.random() * total;
  for (const kind of kinds) {
    pick -= kind.chance;
    if (pick < 0) return kind;
  }
  return null;
}

// Change a plain vehicle into this kind of work vehicle.
function makeWorkVehicle(vehicle, kind) {
  vehicle.kind = kind;
  vehicle.length = kind.length;
  vehicle.width = kind.width;
  vehicle.color = pickOne(kind.colors);
  vehicle.isTruck = kind.length > VAN_LENGTH; // big ones have a deep horn
}

// ---------- Drawing ----------

// traffic.js has already moved the pen, so (0, 0) is the middle of the vehicle and it faces right.
// "l" is its length, and "w" is its width.

const WINDOW_COLOR = "#1c2830";

function drawBlock(color, x, y, width, height) {
  pen.fillStyle = color;
  pen.fillRect(x, y, width, height);
}

// The part where the driver sits, at the front of a big truck. Everything behind it is the dark frame.
function drawCab(l, w, color) {
  drawBlock("#2f3437", -l / 2, -w * 0.4, l, w * 0.8);
  drawBlock(color, l / 2 - 2.1, -w / 2, 2.1, w);
  drawBlock(WINDOW_COLOR, l / 2 - 1.1, -w * 0.42, 0.7, w * 0.84);
}

function outline(color, x, y, width, height) {
  pen.strokeStyle = color;
  pen.lineWidth = 0.2;
  pen.strokeRect(x + 0.1, y + 0.1, width - 0.2, height - 0.2);
}

function drawVan(l, w, color) {
  drawBlock(color, -l / 2, -w / 2, l, w);
  drawBlock(WINDOW_COLOR, l / 2 - 1.6, -w * 0.42, 0.7, w * 0.84);
  // Lines on the roof, and the split between the back doors.
  drawBlock("rgba(0, 0, 0, 0.18)", -l / 2 + 0.5, -w * 0.25, l - 2.6, 0.1);
  drawBlock("rgba(0, 0, 0, 0.18)", -l / 2 + 0.5, w * 0.2, l - 2.6, 0.1);
  drawBlock("rgba(0, 0, 0, 0.35)", -l / 2, -0.04, 0.4, 0.08);
}

function drawPickup(l, w, color) {
  drawBlock(color, -l / 2, -w / 2, l, w);
  drawBlock(WINDOW_COLOR, l * 0.12, -w * 0.4, 0.65, w * 0.8);
  drawBlock(WINDOW_COLOR, -l * 0.08, -w * 0.4, 0.3, w * 0.8);
  drawBlock("#3a3f42", -l / 2 + 0.25, -w * 0.38, l * 0.37, w * 0.76); // the open back
  drawBlock("#b9bfc2", -l / 2 + 0.35, -w * 0.32, 0.6, w * 0.64); // a toolbox
  drawBlock("#d9a441", -l / 2 + 1.1, -w * 0.25, 1, 0.15); // some wood
  drawBlock("#d9a441", -l / 2 + 1.1, w * 0.05, 1, 0.15);
}

function drawBoxTruck(l, w, color) {
  drawCab(l, w, color);
  drawBlock("#dfe3e4", -l / 2, -w / 2, l - 2.2, w);
  drawBlock(color, -l / 2, -0.25, l - 2.2, 0.5); // a stripe along the roof
  outline("#8e989c", -l / 2, -w / 2, l - 2.2, w);
}

function drawFlatbed(l, w, color) {
  drawCab(l, w, color);
  drawBlock("#7a6248", -l / 2, -w / 2, l - 2.4, w);
  // Two stacks of lumber, with straps over them.
  for (const x of [-l / 2 + 0.4, -l / 2 + 3.2]) {
    drawBlock("#dcb877", x, -w * 0.38, 2.5, w * 0.76);
    for (let y = -w * 0.38 + 0.3; y < w * 0.36; y += 0.32) drawBlock("#b08d52", x, y, 2.5, 0.06);
    drawBlock("#d9682b", x + 1.15, -w * 0.38, 0.15, w * 0.76);
  }
}

function drawDumpTruck(l, w, color) {
  drawCab(l, w, color);
  drawBlock(color, -l / 2, -w / 2, l - 2.3, w);
  drawBlock("#6f675d", -l / 2 + 0.3, -w / 2 + 0.25, l - 2.9, w - 0.5); // a load of gravel
  pen.fillStyle = "#8d8478";
  for (const [x, y] of [[-2.9, -0.5], [-2.2, 0.4], [-1.5, -0.3], [-0.8, 0.5], [-0.2, -0.5], [0.4, 0.2]]) {
    pen.beginPath();
    pen.arc(x, y, 0.32, 0, Math.PI * 2);
    pen.fill();
  }
}

function drawGarbageTruck(l, w, color) {
  drawCab(l, w, color);
  drawBlock(color, -l / 2 + 1.4, -w / 2, l - 3.7, w);
  outline("rgba(0, 0, 0, 0.35)", -l / 2 + 1.4, -w / 2, l - 3.7, w);
  for (let x = -l / 2 + 2.5; x < l / 2 - 2.8; x += 1.1) drawBlock("rgba(0, 0, 0, 0.2)", x, -w / 2, 0.15, w);
  // The back, where the garbage goes in.
  drawBlock("#4a5256", -l / 2, -w / 2, 1.4, w);
  drawBlock("#1d2123", -l / 2 + 0.3, -w * 0.36, 0.7, w * 0.72);
}

function drawCementMixer(l, w, color) {
  drawCab(l, w, color);
  // The drum is wide in the middle and narrow at the back.
  pen.fillStyle = "#cfd4d6";
  pen.beginPath();
  pen.moveTo(l / 2 - 2.5, -w * 0.3);
  pen.lineTo(l / 2 - 4, -w * 0.48);
  pen.lineTo(-l / 2 + 2.4, -w * 0.44);
  pen.lineTo(-l / 2 + 0.7, -w * 0.2);
  pen.lineTo(-l / 2 + 0.7, w * 0.2);
  pen.lineTo(-l / 2 + 2.4, w * 0.44);
  pen.lineTo(l / 2 - 4, w * 0.48);
  pen.lineTo(l / 2 - 2.5, w * 0.3);
  pen.closePath();
  pen.fill();
  // Slanted stripes around the drum.
  pen.strokeStyle = color === "#e4e8e8" ? "#d9682b" : color;
  pen.lineWidth = 0.35;
  for (const x of [-1.9, -0.5, 0.9]) {
    pen.beginPath();
    pen.moveTo(x - 0.35, -w * 0.41);
    pen.lineTo(x + 0.35, w * 0.41);
    pen.stroke();
  }
  drawBlock("#7d868a", -l / 2, -0.3, 0.9, 0.6); // the chute
}

function drawTanker(l, w, color) {
  drawCab(l, w, color);
  pen.fillStyle = "#c9cfd2";
  pen.beginPath();
  pen.roundRect(-l / 2, -w / 2, l - 2.5, w, 0.9);
  pen.fill();
  drawBlock("#eef1f2", -l / 2 + 0.5, -w * 0.22, l - 3.5, 0.5); // shine along the top
  for (let x = -l / 2 + 1.4; x < l / 2 - 3; x += 1.9) {
    pen.fillStyle = "#6d777b"; // the lids
    pen.beginPath();
    pen.arc(x, 0.1, 0.3, 0, Math.PI * 2);
    pen.fill();
  }
  drawBlock("#d9682b", -l / 2 + 0.15, -0.45, 0.3, 0.9); // a warning sign
}

function drawLoggingTruck(l, w, color) {
  drawCab(l, w, color);
  // Long logs, each with a lighter cut end at the back.
  const size = w / 5;
  for (let i = 0; i < 5; i++) {
    const y = -w / 2 + i * size;
    drawBlock(i % 2 === 0 ? "#7b5535" : "#8d6440", -l / 2 + (i % 2) * 0.35, y, l - 3, size - 0.05);
    drawBlock("#d8b383", -l / 2 + (i % 2) * 0.35, y, 0.25, size - 0.05);
  }
  for (const x of [-l / 2 + 2, l / 2 - 4]) drawBlock("#3a3f42", x, -w / 2, 0.25, w); // posts that hold them in
}

function drawBus(l, w, color) {
  drawBlock("#eef1f2", -l / 2, -w / 2, l, w);
  drawBlock(color, -l / 2, -w / 2, l, 0.35); // a stripe along each side
  drawBlock(color, -l / 2, w / 2 - 0.35, l, 0.35);
  drawBlock(WINDOW_COLOR, l / 2 - 0.9, -w * 0.44, 0.6, w * 0.88);
  drawBlock("#b9c1c4", -l / 2 + 1, -w * 0.25, 2, w * 0.5); // air conditioning on the roof
  drawBlock("#b9c1c4", 0.8, -0.45, 1, 0.9); // a roof hatch
  drawBlock(color, -l / 2 + 3.6, -w * 0.25, 0.9, w * 0.5);
}
