// This file decides where you start: at the Bastion, or outside a police station if you were busted.

// ---------- Settings: change these numbers and see what happens! ----------

// Each place is where your car appears on the road, and which way it faces.
const START = { x: 296, y: 42.3, angle: -1.934 }; // on Front Street, beside the Bastion

// "building" is a point inside the station. The first one is on the real map.
// The other two are made up for the game, so there's always a station somewhere close.
const STATIONS = [
  { x: -292.9, y: 326.2, angle: 1.004 }, // downtown, on Prideaux Street
  { x: -3031.7, y: -2723.5, angle: -3.13, building: [-3031, -2761] }, // Northfield Road
  { x: -6589.9, y: -6025.1, angle: 0.939, building: [-6616, -6006] }, // the north end, on Uplands Drive
];
const POLICE_STATION = "Police Station"; // buildings with this name get a police badge

// Buildings that have no name on the real map. "x" and "y" are a point inside the building.
const EXTRA_NAMES = [
  { name: "Dover High", x: -6765, y: -7531 }, // McGirr Road
];

// game.js calls this once, when the game starts. The name gives police stations a badge and a police roof.
function nameStations() {
  for (const { name, x, y } of EXTRA_NAMES) {
    const found = MAP.buildings.find((place) => isInside(place, x, y));
    if (found) found.name = name;
  }
  for (const { building } of STATIONS) {
    if (!building) continue;
    const found = MAP.buildings.find((place) => isInside(place, building[0], building[1]));
    if (found) found.name = POLICE_STATION;
  }
}

// Which police station is closest to this place?
function nearestStation(place) {
  function distanceTo(station) {
    return Math.hypot(station.x - place.x, station.y - place.y);
  }
  return STATIONS.reduce((best, station) => (distanceTo(station) < distanceTo(best) ? station : best));
}
