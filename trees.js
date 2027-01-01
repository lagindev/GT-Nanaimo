// This file plants trees and bushes in the parks, in yards and beside the streets.
// The map doesn't say where they are, so we make them up. They're always in the same places.
// Nothing crashes into them: vehicles drive under trees and over bushes.

// ---------- Settings: change these numbers and see what happens! ----------

const TREE_SPACING = 7;       // metres between places where something could grow (bigger means fewer plants)
const PARK_TREES = 0.55;      // how many of those places have a tree in a park (0 is none, 1 is all)
const YARD_TREES = 0.2;       // the same, everywhere else
const PARK_BUSHES = 0.15;     // how many have a bush instead
const YARD_BUSHES = 0.14;
const SEE_THROUGH = 0.4;      // how solid a tree looks when you're under it (1 hides you completely)

// "size" is how far the leaves reach from the middle, in metres: the smallest and the biggest.
const TREE_KINDS = [
  { name: "fir", chance: 4, size: [2, 3.2], colors: ["#2f5d46", "#3a6d50", "#4a8060"] },
  { name: "cedar", chance: 2, size: [1.8, 2.6], colors: ["#47693a", "#567c45", "#688f53"] },
  { name: "maple", chance: 4, size: [2.4, 3.8], colors: ["#4b7d35", "#5d9441", "#74ab52"] },
  { name: "alder", chance: 3, size: [2, 3], colors: ["#64893a", "#7aa249", "#92b75e"] },
  { name: "cherry", chance: 1, size: [1.8, 2.6], colors: ["#b56a86", "#d08aa2", "#e6abbd"] },
];
const BUSH_KINDS = [
  { name: "bush", chance: 4, size: [0.7, 1.2], colors: ["#4d7a3c", "#5f8f49", "#77a65c"] },
  { name: "flowers", chance: 1, size: [0.7, 1], colors: ["#4d7a3c", "#5f8f49", "#f0c6d6"] },
];

// ---------- Deciding what grows where ----------

// The city is split into squares. We plant each square once, the first time you get close to it.
const PLOT_SIZE = TREE_SPACING * 6;
const plots = new Map();      // every square we've planted so far, by name
let nearPlants = [];          // the plants in the squares around you
let plotX = null;             // the square you're in
let plotY = null;
let unplanted = [];           // squares close by that are waiting their turn

// Random numbers that are always the same for the same square.
function plotDice(column, row) {
  let seed = (Math.abs(column * 73856093 + row * 19349663) % 2147483646) + 1;
  function roll() {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  }
  roll(); // The first number is too alike in squares side by side, so skip it.
  return roll;
}

function pickKind(kinds, roll) {
  const total = kinds.reduce((sum, kind) => sum + kind.chance, 0);
  let pick = roll() * total;
  for (const kind of kinds) {
    pick -= kind.chance;
    if (pick < 0) return kind;
  }
  return kinds[0];
}

function plantPlot(column, row) {
  const left = column * PLOT_SIZE;
  const top = row * PLOT_SIZE;
  const roll = plotDice(column, row);
  // Only check the things close to this square. We look in the whole map, because the "near" lists
  // can be a little behind when you're driving fast.
  function closeTo(shapes, reach) {
    return shapes.filter(function (s) {
      return s.right > left - reach && s.left < left + PLOT_SIZE + reach && s.bottom > top - reach && s.top < top + PLOT_SIZE + reach;
    });
  }
  const around = {
    parks: closeTo(MAP.parks, 0),
    buildings: closeTo(MAP.buildings, 6),
    parking: closeTo(MAP.parking, 6),
    roads: closeTo(MAP.roads, 20),
    paths: closeTo(MAP.paths, 8),
    rails: closeTo(MAP.rails, 8),
    piers: closeTo(MAP.piers, 8),
    land: closeTo(MAP.land, 6),
    water: closeTo(MAP.water, 6),
  };

  const plants = [];
  for (let x = left; x < left + PLOT_SIZE - 0.1; x += TREE_SPACING) {
    for (let y = top; y < top + PLOT_SIZE - 0.1; y += TREE_SPACING) {
      // Roll the same number of times for every place, so changing one setting doesn't move everything.
      const plantX = x + roll() * TREE_SPACING;
      const plantY = y + roll() * TREE_SPACING;
      const luck = roll();
      const tree = pickKind(TREE_KINDS, roll);
      const bush = pickKind(BUSH_KINDS, roll);
      const big = roll();
      const turn = roll() * Math.PI * 2;

      const isPark = isInsideAny(around.parks, plantX, plantY);
      const trees = isPark ? PARK_TREES : YARD_TREES;
      const bushes = isPark ? PARK_BUSHES : YARD_BUSHES;
      if (luck >= trees + bushes) continue;
      const isTree = luck < trees;
      const kind = isTree ? tree : bush;
      const size = kind.size[0] + (kind.size[1] - kind.size[0]) * big;
      if (canGrow(plantX, plantY, size, around)) plants.push({ x: plantX, y: plantY, size, turn, kind, isTree });
    }
  }
  return plants;
}

// Is there room for a plant here? It stays clear of everything people and vehicles use.
function canGrow(x, y, size, around) {
  const { minX, maxX, minY, maxY } = MAP.bounds;
  if (x < minX + 5 || x > maxX - 5 || y < minY + 5 || y > maxY - 5) return false;
  for (const road of around.roads) {
    const hasSidewalk = road.kmh && road.kmh < SIDEWALK_LIMIT && road.name; // the same rule as in sidewalks.js
    const edge = road.w / 2 + (hasSidewalk ? SIDEWALK_WIDTH : 0.75);
    if (distanceToLine(road, x, y) < edge + size * 0.8) return false; // A few leaves can hang over.
  }
  if (around.paths.some((path) => distanceToLine(path, x, y) < 0.75 + size * 0.8)) return false;
  if (around.rails.some((rail) => distanceToLine(rail, x, y) < 2 + size)) return false;
  if (around.piers.some((pier) => distanceToLine(pier, x, y) < 2 + size)) return false;
  if (shops.some((shop) => Math.hypot(shop.x - x, shop.y - y) < FIX_DISTANCE + size)) return false;
  if (METRO_STOPS.some((stop) => Math.hypot(stop.x - x, stop.y - y) < 6 + size)) return false; // metro.js
  // Check the middle, and a circle of points around the edge.
  for (let i = 0; i <= 8; i++) {
    const reach = i === 8 ? 0 : size + 0.4;
    const edgeX = x + Math.cos((i / 8) * Math.PI * 2) * reach;
    const edgeY = y + Math.sin((i / 8) * Math.PI * 2) * reach;
    if (isInsideAny(around.buildings, edgeX, edgeY) || isInsideAny(around.parking, edgeX, edgeY)) return false;
    const isWet = i % 2 === 0 && (!isInsideAny(around.land, edgeX, edgeY) || isInsideAny(around.water, edgeX, edgeY));
    if (isWet) return false;
  }
  return true;
}

// ---------- Every moment ----------

// draw() calls this. When you enter a new square, we list the squares around you again.
// The ones you can see are planted right away. The others take turns, so the game never stutters.
function updatePlants() {
  const column = Math.floor(player.x / PLOT_SIZE);
  const row = Math.floor(player.y / PLOT_SIZE);
  const isNew = column !== plotX || row !== plotY;
  if (isNew) {
    plotX = column;
    plotY = row;
    unplanted = [];
    const acrossCount = Math.ceil((canvas.width / 2 / WIDEST_ZOOM + 5) / PLOT_SIZE) + 1;
    const downCount = Math.ceil((canvas.height / 2 / WIDEST_ZOOM + 5) / PLOT_SIZE) + 1;
    for (let i = column - acrossCount; i <= column + acrossCount; i++) {
      for (let j = row - downCount; j <= row + downCount; j++) {
        if (plots.has(i + "," + j)) continue;
        const isInView = distanceOffScreen((i + 0.5) * PLOT_SIZE, (j + 0.5) * PLOT_SIZE) < PLOT_SIZE / 2 + 5;
        if (isInView) plots.set(i + "," + j, plantPlot(i, j));
        else unplanted.push([i, j]);
      }
    }
    listPlants(acrossCount, downCount);
  }
  if (!isNew && unplanted.length > 0) {
    const [i, j] = unplanted.pop();
    const plants = plantPlot(i, j);
    plots.set(i + "," + j, plants);
    nearPlants.push(...plants);
  }
}

function listPlants(acrossCount, downCount) {
  nearPlants = [];
  for (let i = plotX - acrossCount; i <= plotX + acrossCount; i++) {
    for (let j = plotY - downCount; j <= plotY + downCount; j++) {
      nearPlants.push(...(plots.get(i + "," + j) || []));
    }
  }
}

// ---------- Drawing ----------

// Drawing every leaf 60 times a second would be slow. So we draw a few plants of each kind once,
// on small hidden canvases, then copy them.
const PICTURE_SCALE = 20;     // pixels for each metre
const PICTURES_EACH = 3;      // how many different looking plants of each kind

function makePictures(kind) {
  const pictures = [];
  for (let n = 0; n < PICTURES_EACH; n++) {
    const picture = document.createElement("canvas");
    const size = kind.size[1];
    picture.width = picture.height = Math.ceil((size + 0.3) * 2 * PICTURE_SCALE);
    const brush = picture.getContext("2d");
    brush.translate(picture.width / 2, picture.height / 2);
    brush.scale(PICTURE_SCALE, PICTURE_SCALE);
    const roll = plotDice(n * 7 + 3, Math.round(size * 100));
    if (kind.name === "fir" || kind.name === "cedar") paintPointy(brush, size, kind.colors, roll);
    else paintLeafy(brush, size, kind, roll);
    pictures.push(picture);
  }
  return pictures;
}

// Firs and cedars look like stars from above, with smaller stars on top.
function paintPointy(brush, size, colors, roll) {
  const points = 11 + Math.floor(roll() * 4);
  colors.forEach(function (color, layer) {
    const reach = size * [1, 0.68, 0.36][layer];
    brush.beginPath();
    for (let i = 0; i < points * 2; i++) {
      const angle = ((i + layer * 0.7) / (points * 2)) * Math.PI * 2;
      const distance = reach * (i % 2 === 0 ? 0.88 + roll() * 0.12 : 0.66);
      brush.lineTo(Math.cos(angle) * distance, Math.sin(angle) * distance);
    }
    brush.closePath();
    brush.fillStyle = color;
    brush.fill();
    if (layer === 0) drawLeafEdge(brush);
  });
}

// Other trees and bushes are a bunch of round clumps of leaves.
function paintLeafy(brush, size, kind, roll) {
  const clumps = [];
  const count = 7;
  for (let i = 0; i < count; i++) {
    const angle = ((i + roll() * 0.5) / count) * Math.PI * 2;
    clumps.push({ x: Math.cos(angle) * size * 0.58, y: Math.sin(angle) * size * 0.58, r: size * (0.34 + roll() * 0.08) });
  }
  function paint(color, shrink, moveX, moveY) {
    brush.fillStyle = color;
    brush.beginPath();
    for (const { x, y, r } of clumps) {
      brush.moveTo(x + moveX + r * shrink, y + moveY);
      brush.arc(x + moveX, y + moveY, r * shrink, 0, Math.PI * 2);
    }
    brush.moveTo(size * 0.6, 0);
    brush.arc(0, 0, size * 0.6, 0, Math.PI * 2);
    brush.fill();
  }
  // The dark edge is the same shape, slightly bigger.
  const edge = 1 + 0.14 / (size * 0.38);
  paint("#2c3d26", edge, 0, 0);
  paint(kind.colors[0], 1, 0, 0);
  // Lighter leaves on the side facing the sun.
  for (const { x, y, r } of clumps) {
    dot(brush, x - r * 0.15, y - r * 0.2, r * 0.7, kind.colors[1]);
  }
  dot(brush, -size * 0.06, -size * 0.08, size * 0.42, kind.colors[1]);
  for (let i = 0; i < 9; i++) {
    const angle = roll() * Math.PI * 2;
    const distance = roll() * size * 0.65;
    dot(brush, Math.cos(angle) * distance, Math.sin(angle) * distance, size * (0.07 + roll() * 0.07), kind.colors[2]);
  }
}

function dot(brush, x, y, size, color) {
  brush.fillStyle = color;
  brush.beginPath();
  brush.arc(x, y, size, 0, Math.PI * 2);
  brush.fill();
}

function drawLeafEdge(brush) {
  brush.strokeStyle = "#1f3a2c";
  brush.lineWidth = 0.14;
  brush.lineJoin = "round";
  brush.stroke();
}

function visiblePlants(isTree) {
  return nearPlants.filter((plant) => plant.isTree === isTree && distanceOffScreen(plant.x, plant.y) < plant.size + 2);
}

function drawPlant(plant) {
  const { kind, size } = plant;
  if (!kind.pictures) kind.pictures = makePictures(kind);
  const picture = kind.pictures[Math.floor(plant.turn * 10) % PICTURES_EACH];
  const width = (picture.width / PICTURE_SCALE) * (size / kind.size[1]);
  pen.save();
  pen.translate(plant.x, plant.y);
  // Only turn them a little, so the light always comes from the same side.
  pen.rotate((plant.turn - Math.PI) * 0.15);
  pen.drawImage(picture, -width / 2, -width / 2, width, width);
  pen.restore();
}

// Shadows fall on the ground, so game.js draws them under the vehicles. Bushes are down there too.
function drawBushes() {
  updatePlants();
  pen.fillStyle = "rgba(25, 40, 30, 0.28)";
  pen.beginPath();
  for (const plant of nearPlants) {
    if (distanceOffScreen(plant.x, plant.y) > plant.size + 3) continue;
    const move = plant.isTree ? 1.1 : 0.35; // Taller things have longer shadows.
    const r = plant.size * 0.9;
    pen.moveTo(plant.x + move + r, plant.y + move);
    pen.arc(plant.x + move, plant.y + move, r, 0, Math.PI * 2);
  }
  pen.fill();
  visiblePlants(false).forEach(drawPlant);
}

// Trees go on top of the vehicles and people. The ones above you turn see-through.
function drawTrees() {
  for (const plant of visiblePlants(true)) {
    const distance = Math.hypot(plant.x - player.x, plant.y - player.y);
    pen.globalAlpha = distance < plant.size + player.length / 2 ? SEE_THROUGH : 1;
    drawPlant(plant);
  }
  pen.globalAlpha = 1;
}
