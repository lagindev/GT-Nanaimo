// This file draws the roofs. Every one is made up by the code below, so there are no photos in it.
// The map only tells us a building's shape and sometimes its name, so we choose a roof by its size.

// ---------- Settings: change these numbers and see what happens! ----------

const HOUSE_SIZE = 250;       // buildings smaller than this get a sloped roof, in square metres
const METAL_SHARE = 0.3;      // the share of bigger buildings with a metal roof
const METAL_LIMIT = 3000;     // buildings bigger than this, like malls, are always flat
const ROOF_CLUTTER = 90;      // square metres of flat roof for each fan or vent (bigger means fewer)
const SHADOW_LENGTH = 1.6;    // how far a building's shadow reaches, in metres

const SHINGLE_COLORS = [[122, 84, 68], [96, 101, 108], [140, 74, 62], [104, 92, 78], [84, 104, 98]];
const FLAT_COLORS = [[176, 170, 158], [156, 158, 160], [188, 174, 148], [134, 136, 140]];
const METAL_COLORS = [[120, 146, 160], [164, 170, 172], [112, 140, 122], [158, 92, 78]];

// These buildings always get the same roof. "trim" is the colour around the edge.
const SPECIAL_ROOFS = {
  "The Bastion": { kind: "tower", color: [110, 82, 62] },
  "Police Station": { kind: "flat", color: [142, 152, 166], trim: [52, 84, 140] },
  "Nanaimo Fire Station #1": { kind: "flat", color: [176, 168, 160], trim: [176, 52, 44] },
  "Esquimalt and Nanaimo Railway Station": { kind: "sloped", color: [132, 62, 52] },
};

// ---------- Helpers ----------

// Make a colour lighter (more than 1) or darker (less than 1).
function shade(color, amount) {
  return "rgb(" + color.map((value) => Math.min(255, Math.round(value * amount))).join(",") + ")";
}

// Random numbers that are always the same for the same building, so its roof never changes.
function makeDice(building) {
  let seed = Math.abs(Math.round(building.p[0] * 131 + building.p[1] * 977)) % 2147483646 + 1;
  return function () {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
}

function roofArea(building) {
  const p = building.p;
  let total = 0;
  let j = p.length - 2;
  for (let i = 0; i < p.length; i += 2) {
    total += p[j] * p[i + 1] - p[i] * p[j + 1];
    j = i;
  }
  return Math.abs(total / 2);
}

// Path2D remembers a shape, so we only have to work it out once.
function makePath(points, closed) {
  const path = new Path2D();
  points.forEach(([x, y]) => path.lineTo(x, y));
  if (closed) path.closePath();
  return path;
}

// Find which way a building faces, and the box that fits around it when it's turned that way.
// "along" is measured down the longer side, and "across" is measured down the shorter side.
function measure(building) {
  const p = building.p;
  let x = 0;
  let y = 0;
  for (let i = 0; i < p.length; i += 2) {
    const dx = p[(i + 2) % p.length] - p[i];
    const dy = p[(i + 3) % p.length] - p[i + 1];
    // Walls usually meet at right angles. Multiplying by 4 makes all four directions count as one.
    const angle = Math.atan2(dy, dx) * 4;
    x += Math.cos(angle) * Math.hypot(dx, dy);
    y += Math.sin(angle) * Math.hypot(dx, dy);
  }
  let box = boxAround(p, Math.atan2(y, x) / 4);
  if (box.right - box.left < box.bottom - box.top) box = boxAround(p, box.angle + Math.PI / 2);
  return box;
}

function boxAround(p, angle) {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const box = { angle, left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity };
  for (let i = 0; i < p.length; i += 2) {
    const along = p[i] * cos + p[i + 1] * sin;
    const across = -p[i] * sin + p[i + 1] * cos;
    box.left = Math.min(box.left, along);
    box.right = Math.max(box.right, along);
    box.top = Math.min(box.top, across);
    box.bottom = Math.max(box.bottom, across);
  }
  // Turn a place on the roof back into a place on the map.
  box.place = (along, across) => [along * cos - across * sin, along * sin + across * cos];
  return box;
}

// ---------- Homes that are joined together ----------

// Duplexes and townhouses share walls, so they should share a roof colour too.
// Homes that touch have a corner in the same place. Each one points to a neighbour, and
// following the pointers always leads to the same "first" home for the whole row.
function firstInRow(building) {
  while (building.neighbour) building = building.neighbour;
  return building;
}

function joinRows() {
  const corners = new Map();
  for (const building of MAP.buildings) {
    if (roofArea(building) >= HOUSE_SIZE) continue;
    for (let i = 0; i < building.p.length; i += 2) {
      const corner = building.p[i] + "," + building.p[i + 1];
      if (!corners.has(corner)) {
        corners.set(corner, building);
        continue;
      }
      const first = firstInRow(corners.get(corner));
      const other = firstInRow(building);
      if (first !== other) other.neighbour = first;
    }
  }
}
joinRows();

// ---------- Designing a roof ----------

// A roof is a list of layers: shapes to fill or lines to draw, in order.
function designRoof(building) {
  const dice = makeDice(building);
  const pick = (list) => list[Math.floor(dice() * list.length)];
  const area = roofArea(building);
  const box = measure(building);
  const special = SPECIAL_ROOFS[building.name] || {};
  const layers = [];
  const roof = {
    layers,
    fill: (path, color) => layers.push({ path, color, width: 0 }),
    line: (path, color, width) => layers.push({ path, color, width }),
  };

  let kind = special.kind;
  if (!kind) {
    const metal = dice() < METAL_SHARE;
    kind = area < HOUSE_SIZE ? "sloped" : metal && area < METAL_LIMIT ? "metal" : "flat";
  }
  const corners = [];
  for (let i = 0; i < building.p.length; i += 2) corners.push([building.p[i], building.p[i + 1]]);
  building.roofEdge = makePath(corners, true);

  if (kind === "tower") addTowerRoof(roof, corners, special.color);
  if (kind === "sloped") {
    const rowDice = makeDice(firstInRow(building)); // the same for the whole row
    const color = SHINGLE_COLORS[Math.floor(rowDice() * SHINGLE_COLORS.length)];
    addSlopedRoof(roof, building, box, special.color || color, dice);
  }
  if (kind === "metal") addMetalRoof(roof, box, special.color || pick(METAL_COLORS));
  if (kind === "flat") addFlatRoof(roof, building, special.color || pick(FLAT_COLORS), special.trim);
  if (kind === "flat" || kind === "metal") addClutter(roof, building, box, area, dice);
  return layers;
}

// The sun is up and to the left. Slopes that face it are brighter.
function sunlight(angle) {
  return 1 + 0.17 * Math.cos(angle + Math.PI * 0.7);
}

// Two long slopes meet at a ridge. Some roofs slope down at the ends too.
function addSlopedRoof(roof, building, box, color, dice) {
  const { left, right, top, bottom, angle, place } = box;
  const middle = (top + bottom) / 2;
  const half = (bottom - top) / 2;
  const slopedEnds = dice() < 0.5;
  const inset = slopedEnds ? Math.min(half, (right - left) / 2) : 0;
  const ridge = [place(left + inset, middle), place(right - inset, middle)];
  const upper = [place(left, top), place(right, top)];
  const lower = [place(left, bottom), place(right, bottom)];

  roof.fill(makePath([...upper, ridge[1], ridge[0]], true), shade(color, sunlight(angle - Math.PI / 2)));
  roof.fill(makePath([...lower, ridge[1], ridge[0]], true), shade(color, sunlight(angle + Math.PI / 2)));
  if (slopedEnds) {
    roof.fill(makePath([upper[0], ridge[0], lower[0]], true), shade(color, sunlight(angle + Math.PI)));
    roof.fill(makePath([upper[1], ridge[1], lower[1]], true), shade(color, sunlight(angle)));
  }

  // Rows of shingles. They follow the slopes, so they're shorter near the ridge on some roofs.
  const rows = new Path2D();
  for (let up = 1; up < half; up += 1) {
    const end = slopedEnds ? (inset * up) / half : 0;
    const loop = [place(left + end, top + up), place(right - end, top + up), place(right - end, bottom - up), place(left + end, bottom - up)];
    rows.moveTo(...loop[0]);
    rows.lineTo(...loop[1]);
    if (slopedEnds) rows.lineTo(...loop[2]);
    else rows.moveTo(...loop[2]);
    rows.lineTo(...loop[3]);
    if (slopedEnds) rows.closePath();
  }
  roof.line(rows, "rgba(0, 0, 0, 0.13)", 0.14);
  if (slopedEnds) {
    for (const side of [0, 1]) {
      roof.line(makePath([upper[side], ridge[side], lower[side]]), shade(color, 1.25), 0.25);
    }
  }
  roof.line(makePath(ridge), shade(color, 1.35), 0.4);

  // A chimney beside the ridge.
  if (dice() < 0.55) {
    const along = left + inset + (right - left - inset * 2) * (0.2 + dice() * 0.6);
    addBox3D(roof, building, box, along, middle - half * 0.35, 0.9, 0.9, [150, 78, 62], function (x, y) {
      roof.fill(square(box, x, y, 0.4, 0.4), "#2b2422");
    });
  }
}

// A pointed roof with one slope for each wall, and a flag on top.
function addTowerRoof(roof, corners, color) {
  const x = corners.reduce((sum, corner) => sum + corner[0], 0) / corners.length;
  const y = corners.reduce((sum, corner) => sum + corner[1], 0) / corners.length;
  corners.forEach(function (corner, i) {
    const next = corners[(i + 1) % corners.length];
    const facing = Math.atan2((corner[1] + next[1]) / 2 - y, (corner[0] + next[0]) / 2 - x);
    roof.fill(makePath([corner, next, [x, y]], true), shade(color, sunlight(facing)));
  });
  for (const size of [0.8, 0.6, 0.4, 0.2]) {
    const ring = corners.map((corner) => [x + (corner[0] - x) * size, y + (corner[1] - y) * size]);
    roof.line(makePath(ring, true), "rgba(0, 0, 0, 0.16)", 0.14);
  }
  for (const corner of corners) roof.line(makePath([corner, [x, y]]), shade(color, 1.3), 0.18);
  roof.line(makePath([[x, y], [x + 0.1, y - 2.6]]), "#f1ede2", 0.2);
  roof.fill(makePath([[x + 0.1, y - 2.6], [x + 2.1, y - 2.2], [x + 0.1, y - 1.5]], true), "#d8483a");
}

// Long metal panels with a raised seam between them.
function addMetalRoof(roof, box, color) {
  const { left, right, top, bottom, angle, place } = box;
  const middle = (top + bottom) / 2;
  roof.fill(makePath([place(left, top), place(right, top), place(right, middle), place(left, middle)], true), shade(color, sunlight(angle - Math.PI / 2)));
  roof.fill(makePath([place(left, middle), place(right, middle), place(right, bottom), place(left, bottom)], true), shade(color, sunlight(angle + Math.PI / 2)));
  const seams = new Path2D();
  for (let along = left + 1.5; along < right; along += 1.5) {
    seams.moveTo(...place(along, top));
    seams.lineTo(...place(along, bottom));
  }
  roof.line(seams, "rgba(0, 0, 0, 0.14)", 0.16);
  roof.line(makePath([place(left, middle), place(right, middle)]), shade(color, 1.25), 0.5);
}

// A gravel roof with a low wall around the edge.
function addFlatRoof(roof, building, color, trim) {
  roof.fill(building.roofEdge, shade(color, 1));
  roof.line(building.roofEdge, shade(color, 0.84), 2.6); // the wall's shadow
  roof.line(building.roofEdge, trim ? shade(trim, 1) : shade(color, 1.16), 1.6);
}

// ---------- Things on the roof ----------

function square(box, along, across, width, height) {
  return makePath([
    box.place(along - width / 2, across - height / 2),
    box.place(along + width / 2, across - height / 2),
    box.place(along + width / 2, across + height / 2),
    box.place(along - width / 2, across + height / 2),
  ], true);
}

// Does a box this size fit on the roof here, without hanging over the edge?
function fitsOnRoof(building, box, along, across, width, height) {
  return [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, 0]].every(function ([right, down]) {
    return isInside(building, ...box.place(along + (right * width) / 2, across + (down * height) / 2));
  });
}

// A small box with a shadow. "addTop" draws whatever goes on top of it.
function addBox3D(roof, building, box, along, across, width, height, color, addTop) {
  if (!fitsOnRoof(building, box, along, across, width + 1, height + 1)) return;
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([right, down]) => box.place(along + (right * width) / 2, across + (down * height) / 2));
  roof.fill(makePath(corners.map(([x, y]) => [x + 0.4, y + 0.5]), true), "rgba(0, 0, 0, 0.25)");
  roof.fill(makePath(corners, true), shade(color, 1));
  roof.line(makePath(corners, true), shade(color, 0.65), 0.12);
  addTop(along, across);
}

function circle(box, along, across, size) {
  const path = new Path2D();
  const [x, y] = box.place(along, across);
  path.arc(x, y, size, 0, Math.PI * 2);
  return path;
}

// Scatter air conditioners, skylights and vents around a big roof.
function addClutter(roof, building, box, area, dice) {
  const count = Math.min(150, Math.round(area / ROOF_CLUTTER));
  const placed = [];
  for (let tries = 0; tries < count * 12 && placed.length < count; tries++) {
    const along = box.left + dice() * (box.right - box.left);
    const across = box.top + dice() * (box.bottom - box.top);
    if (placed.some((other) => Math.hypot(other.along - along, other.across - across) < 5)) continue;
    if (!fitsOnRoof(building, box, along, across, 5, 4.5)) continue;
    placed.push({ along, across });

    const type = dice();
    if (type < 0.45) {
      addBox3D(roof, building, box, along, across, 2.8, 1.9, [204, 208, 208], function (x, y) {
        for (const side of [-0.65, 0.65]) {
          roof.fill(circle(box, x + side, y, 0.5), "#5d6468"); // the fans
          roof.fill(circle(box, x + side, y, 0.16), "#c9cfd0");
        }
      });
    } else if (type < 0.7) {
      addBox3D(roof, building, box, along, across, 2.4, 1.6, [126, 178, 200], function (x, y) {
        // Some skylights glow at night. citylights.js needs to know where they are.
        if (!building.skylights) building.skylights = [];
        building.skylights.push({ path: square(box, x, y, 2.3, 1.5), sleepy: Math.abs(Math.sin(x * 12.9 + y * 78.2) * 43758) % 1 });
        roof.line(makePath([box.place(x, y - 0.8), box.place(x, y + 0.8)]), "#eef4f5", 0.14);
        roof.line(makePath([box.place(x - 1, y + 0.4), box.place(x - 0.4, y - 0.5)]), "rgba(255, 255, 255, 0.7)", 0.2);
      });
    } else {
      roof.fill(circle(box, along + 0.3, across + 0.3, 0.55), "rgba(0, 0, 0, 0.25)");
      roof.fill(circle(box, along, across, 0.5), "#d3d6d5");
      roof.fill(circle(box, along, across, 0.25), "#4a5054");
    }
  }
}

// ---------- Drawing ----------

// game.js calls this before it draws the buildings, so the shadows go underneath them.
function drawRoofShadows(buildings) {
  pen.fillStyle = "rgba(20, 28, 32, 0.28)";
  for (const building of buildings) {
    // Design each roof the first time we see it, then keep it.
    if (!building.roof) building.roof = designRoof(building);
    pen.save();
    pen.translate(SHADOW_LENGTH, SHADOW_LENGTH);
    pen.fill(building.roofEdge);
    pen.restore();
  }
}

// And this one after, so the roofs go on top.
function drawRoofs(buildings) {
  for (const building of buildings) {
    pen.save();
    pen.clip(building.roofEdge); // Nothing can hang over the edge.
    for (const layer of building.roof) {
      if (layer.width > 0) {
        pen.strokeStyle = layer.color;
        pen.lineWidth = layer.width;
        pen.stroke(layer.path);
      } else {
        pen.fillStyle = layer.color;
        pen.fill(layer.path);
      }
    }
    pen.restore();
    pen.strokeStyle = "#4b3a33";
    pen.lineWidth = 0.4;
    pen.stroke(building.roofEdge);
  }
}
