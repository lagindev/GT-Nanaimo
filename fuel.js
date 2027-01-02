// This file gives speedboats a gas tank, and runs the gas docks at the marinas where you fill it up.
// Each boat remembers its own gas level, so it's the same when you climb back in. Rowboats don't need gas!

// ---------- Settings: change these numbers and see what happens! ----------

const TANK_TIME = 300;        // how many seconds of boating a full tank lasts (300 is 5 minutes)
const GAS_PRICE = 6;          // how many dollars a minute of boating costs, so a full tank is $30 (0 is free)
const FILL_TIME = 6;          // how many seconds it takes to fill an empty tank
const FILL_DISTANCE = 6;      // how close to the middle of the gas spot you must stop, in metres
const LOW_GAS = 60;           // the bar turns red when this many seconds are left
const GAS_IS_LOW = "I'm running low on gas!";
const GAS_IS_GONE = "I'm out of gas!";

// x and y are where you stop your boat. The pump stands beside it, on the dock or inside the gas station.
// Lantern Gas and Splash n Dash are on the real map. The ones with a "name" here are made up, so we build them a station.
const GAS_DOCKS = [
  { x: 442.5, y: -115.5, pumpX: 446.4, pumpY: -112.4 },   // Lantern Gas, at the downtown marina
  { x: 320.6, y: -399.6, pumpX: 322.7, pumpY: -395, name: "Otter Gas" },     // Front Street
  { x: -126.1, y: -1223.9, pumpX: -124.7, pumpY: -1219.1, name: "Buoy Oh Buoy Gas" }, // Townsite Road
  { x: -351.6, y: -1736.3, pumpX: -351.7, pumpY: -1731.3, name: "Knot Empty Gas" }, // Stewart Avenue, south
  { x: -544.3, y: -2452.4, pumpX: -549, pumpY: -2450.7 }, // Splash n Dash Boat Gas, Stewart Avenue
  { x: -582.1, y: -2650.9, pumpX: -577.1, pumpY: -2651.2, name: "Seagull Gas" }, // Zorkin Road
  { x: 786.7, y: -1436.6, pumpX: 791.6, pumpY: -1435.6, name: "Barnacle Gas" }, // the island across the harbour
  { x: 974.7, y: -1087.3, pumpX: 973.7, pumpY: -1092.2, name: "Pirate Gas" }, // Pirates Lane
  { x: -1548.3, y: -4661.3, pumpX: -1552.8, pumpY: -4658.9, name: "Fill & Chill Gas" }, // Hammond Bay Road
];

const STATION_LENGTH = 11;    // the size of the gas station buildings, in metres
const STATION_WIDTH = 5.2;
const STATION_ROOF = { kind: "sloped", color: [158, 76, 66] }; // red, like Lantern Gas

const gasBox = document.getElementById("gas");
const gasBar = document.getElementById("gas-bar");
const gasText = document.getElementById("gas-text");

let isFilling = false;
let nextGlug = 0;
let paidGas = 0;              // gas you've paid for that isn't in the tank yet, in seconds of boating
let gasBill = 0;              // how many dollars this visit has cost so far

// ---------- Building the stations ----------

// game.js calls this once, before the boats are tied up, so no boat is left where a station goes.
// Each building floats beside the dock, across from the pump, so you can still walk past it.
function buildGasStations() {
  for (const { x, y, pumpX, pumpY, name } of GAS_DOCKS) {
    if (!name) continue;
    const distance = Math.hypot(pumpX - x, pumpY - y);
    const dx = (pumpX - x) / distance; // the direction from the boat to the pump
    const dy = (pumpY - y) / distance;
    const middleX = pumpX + dx * (STATION_WIDTH / 2 + 1.8);
    const middleY = pumpY + dy * (STATION_WIDTH / 2 + 1.8);
    const p = [];
    for (const [along, across] of [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]]) {
      p.push(middleX - dy * along * STATION_LENGTH + dx * across * STATION_WIDTH);
      p.push(middleY + dx * along * STATION_LENGTH + dy * across * STATION_WIDTH);
    }
    MAP.buildings.push({ name, p });
    SPECIAL_ROOFS[name] = STATION_ROOF; // roofs.js
  }
  SPECIAL_ROOFS["Splash n Dash Boat Gas"] = STATION_ROOF;
}

// ---------- The tank ----------

function isInSpeedboat() {
  return player.isBoat === true && player.kind.name === "speedboat";
}

// boats.js calls this while you drive a speedboat. It uses gas when it's moving or when you press a key to go.
// The answer is false if the tank is empty.
function burnGas(boat, isPressing, time) {
  if (!isPressing && Math.abs(boat.speed) < 0.5) return boat.gas > 0;
  const before = boat.gas;
  boat.gas = Math.max(0, boat.gas - time);
  if (before > LOW_GAS && boat.gas <= LOW_GAS) say(GAS_IS_LOW); // boats.js
  if (before > 0 && boat.gas === 0) say(GAS_IS_GONE);
  return boat.gas > 0;
}

function nearestGasDock() {
  const distance = (dock) => Math.hypot(dock.x - player.x, dock.y - player.y);
  return GAS_DOCKS.reduce((best, dock) => (distance(dock) < distance(best) ? dock : best));
}

function gasDockHere() {
  const dock = nearestGasDock();
  return Math.hypot(dock.x - player.x, dock.y - player.y) < FILL_DISTANCE ? dock : null;
}

// ---------- Paying ----------

// The pump sells gas one dollar at a time. The answer is false if you have no money left.
function payForGas() {
  if (GAS_PRICE === 0) paidGas = Infinity;
  if (paidGas < 0.001 && money > 0) { // Adding up lots of tiny amounts isn't perfectly exact, so we don't check for 0.
    money--; // taxis.js
    gasBill++;
    paidGas = 60 / GAS_PRICE;
  }
  return paidGas >= 0.001;
}

// How many dollars to fill the tank?
function fillPrice() {
  return Math.max(0, Math.ceil(((TANK_TIME - player.gas - paidGas) / 60) * GAS_PRICE - 0.001));
}

// ---------- Every moment ----------

// game.js calls this about 60 times a second.
function updateGas(time) {
  const isAboard = isInSpeedboat() && !isGameOver();
  const wasFilling = isFilling;
  isFilling = isAboard && player.gas < TANK_TIME && Math.abs(player.speed) < 0.5 && gasDockHere() !== null && payForGas();
  if (isFilling) {
    if (!wasFilling) nextGlug = 0;
    nextGlug -= time;
    if (nextGlug <= 0) {
      playGlug(player.gas / TANK_TIME); // sound.js
      nextGlug = 0.22;
    }
    const added = Math.min(TANK_TIME - player.gas, paidGas, (TANK_TIME / FILL_TIME) * time);
    player.gas = Math.min(TANK_TIME, player.gas + added);
    if (TANK_TIME - player.gas < 0.001) player.gas = TANK_TIME;
    paidGas -= added;
    if (player.gas === TANK_TIME) playAllDone(); // ding-ding!
  } else if (gasBill > 0) {
    showNews("You paid $" + gasBill + " for gas"); // taxis.js
    gasBill = 0;
  }

  gasBox.hidden = !isAboard;
  if (!isAboard) return;
  const seconds = Math.ceil(player.gas);
  gasBar.style.width = (player.gas / TANK_TIME) * 100 + "%";
  gasText.textContent = Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
  gasBox.classList.toggle("low", player.gas <= LOW_GAS);
}

// walking.js shows this in the hint box. The answer is "" if there's nothing to say.
function gasHint() {
  if (!isInSpeedboat()) return "";
  if (isFilling) return "Filling up... " + Math.floor((player.gas / TANK_TIME) * 100) + "%";
  if (gasDockHere() && player.gas < TANK_TIME * 0.95) {
    if (money === 0 && fillPrice() > 0) return "You have no money for gas";
    return fillPrice() > money ? "Stop here for $" + money + " of gas" : "Stop here to fill up ($" + fillPrice() + ")";
  }
  if (player.gas > LOW_GAS || player.gas === 0) return "";
  const dock = nearestGasDock();
  const far = Math.hypot(dock.x - player.x, dock.y - player.y);
  // Split the circle into 8 directions. On the map, y gets bigger as you go south.
  const names = ["east", "south-east", "south", "south-west", "west", "north-west", "north", "north-east"];
  const direction = names[(Math.round(Math.atan2(dock.y - player.y, dock.x - player.x) / (Math.PI / 4)) + 8) % 8];
  return "Low on gas! The closest gas dock is " + (far < 1000 ? Math.round(far / 10) * 10 + " m" : (far / 1000).toFixed(1) + " km") + " " + direction;
}

// ---------- Drawing ----------

// An orange circle on the water shows where to stop, and a pump stands on the dock.
function drawGasDocks() {
  for (const { x, y, pumpX, pumpY } of GAS_DOCKS) {
    if (distanceOffScreen(x, y) > 10) continue;
    pen.fillStyle = "rgba(235, 130, 30, 0.9)";
    pen.strokeStyle = "white";
    pen.lineWidth = 0.3;
    pen.beginPath();
    pen.arc(x, y, 3.2, 0, Math.PI * 2);
    pen.fill();
    pen.stroke();
    pen.fillStyle = "white";
    pen.font = "bold 2.1px system-ui, sans-serif";
    pen.textAlign = "center";
    pen.textBaseline = "middle";
    pen.fillText("GAS", x, y);
    pen.textBaseline = "alphabetic";

    // The pump: a red box with a white screen, and a hose reaching toward the water.
    pen.strokeStyle = "#1f2d28";
    pen.lineWidth = 0.2;
    pen.beginPath();
    pen.moveTo(pumpX, pumpY);
    pen.lineTo(pumpX + (x - pumpX) * 0.35, pumpY + (y - pumpY) * 0.35);
    pen.stroke();
    pen.fillStyle = "#d8433a";
    pen.fillRect(pumpX - 0.7, pumpY - 0.9, 1.4, 1.8);
    pen.strokeRect(pumpX - 0.7, pumpY - 0.9, 1.4, 1.8);
    pen.fillStyle = "white";
    pen.fillRect(pumpX - 0.4, pumpY - 0.6, 0.8, 0.6);
  }
}

// While you're in a speedboat, the mini-map marks the closest gas dock. If it's too far away, its mark waits at the edge.
function drawGasOnMiniMap() {
  if (!isInSpeedboat()) return;
  const dock = nearestGasDock();
  const scale = MINI_SIZE / MINI_RANGE;
  const middle = MINI_SIZE / 2;
  const edge = middle - 12;
  const x = middle + Math.max(-edge, Math.min(edge, (dock.x - player.x) * scale));
  const y = middle + Math.max(-edge, Math.min(edge, (dock.y - player.y) * scale));
  miniPen.fillStyle = "#eb821e";
  miniPen.strokeStyle = "white";
  miniPen.lineWidth = 2;
  miniPen.beginPath();
  miniPen.arc(x, y, 9, 0, Math.PI * 2);
  miniPen.fill();
  miniPen.stroke();
  miniPen.fillStyle = "white";
  miniPen.font = "bold 12px system-ui, sans-serif";
  miniPen.textAlign = "center";
  miniPen.textBaseline = "middle";
  miniPen.fillText("G", x, y + 0.5);
  miniPen.textBaseline = "alphabetic";
}
