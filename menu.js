// This file runs the pause menu, including saving and loading the game.

const menu = document.getElementById("menu");
const mainPage = document.getElementById("menu-main");
const controlsPage = document.getElementById("menu-controls");
const aboutPage = document.getElementById("menu-about");
const resumeButton = document.getElementById("resume");
const loadButton = document.getElementById("load");
const backButton = document.getElementById("back");
const aboutBackButton = document.getElementById("about-back");
const menuMessage = document.getElementById("menu-message");

// The name of our saved game on the browser's notepad (localStorage).
const SAVE_NAME = "gt-nanaimo-save";

// game.js checks this, and stops moving the car while the menu is open.
let menuOpen = false;

// ---------- Opening and closing ----------

function openMenu() {
  menuOpen = true;
  keys = {}; // Let go of every key, so the car doesn't drive off afterward.
  pauseSound(true);
  menu.hidden = false;
  menuMessage.textContent = "";
  loadButton.disabled = readSave() === null;
  showMainPage();
}

function closeMenu() {
  menuOpen = false;
  menu.hidden = true;
  document.activeElement.blur(); // Stop Space from pressing a menu button while driving.
  pauseSound(false);
}

function toggleMenu() {
  if (menuOpen) {
    closeMenu();
  } else {
    openMenu();
  }
}

function showMainPage() {
  metroPage.hidden = true; // metro.js
  controlsPage.hidden = true;
  aboutPage.hidden = true;
  mainPage.hidden = false;
  resumeButton.focus();
}

function showControlsPage() {
  mainPage.hidden = true;
  controlsPage.hidden = false;
  backButton.focus();
}

function showMetroPage() {
  mainPage.hidden = true;
  metroPage.hidden = false;
}

function showAboutPage() {
  mainPage.hidden = true;
  aboutPage.hidden = false;
  aboutBackButton.focus({ preventScroll: true }); // Start reading at the top on small screens.
}

// ---------- Saving and loading ----------

function saveGame() {
  // If the car is in the water, save the last safe place instead.
  // On foot, save where you left your vehicle. In a boat, save the last place you were on a road.
  const place = splashTime > 0 || player.isBoat ? safe : player.onFoot ? lastCar || safe : player;
  const save = { x: place.x, y: place.y, angle: place.angle, hits: Math.min(place.hits || 0, FIRE_HITS), money: money, hour: hour };

  // localStorage only keeps text, so JSON.stringify turns our save into text.
  try {
    localStorage.setItem(SAVE_NAME, JSON.stringify(save));
  } catch (error) {
    menuMessage.textContent = "Sorry, this browser wouldn't save the game.";
    return;
  }
  loadButton.disabled = false;
  const road = findRoad(place.x, place.y);
  menuMessage.textContent = road && road.name ? "Game saved on " + road.name + "." : "Game saved.";
}

// Read the saved game. The answer is null if there isn't one we can use.
function readSave() {
  try {
    const save = JSON.parse(localStorage.getItem(SAVE_NAME));
    if (save && Number.isFinite(save.x) && Number.isFinite(save.y) && Number.isFinite(save.angle)) {
      if (!(save.hits >= 0 && save.hits <= FIRE_HITS)) save.hits = 0; // Older saves don't have this.
      if (!(save.money >= 0)) save.money = START_MONEY; // taxis.js
      if (!(save.hour >= 0 && save.hour < 24)) save.hour = START_HOUR; // daynight.js
      return save;
    }
  } catch (error) {
    // The save was damaged or blocked, so act as if there isn't one.
  }
  return null;
}

function loadGame() {
  const save = readSave();
  if (save === null) return;
  splashTime = 0;
  safe = save;
  startOver(save);
  money = save.money; // taxis.js
  hour = save.hour; // daynight.js
  closeMenu();
}

// ---------- Buttons ----------

document.getElementById("menu-button").addEventListener("click", openMenu);
resumeButton.addEventListener("click", closeMenu);
document.getElementById("save").addEventListener("click", saveGame);
loadButton.addEventListener("click", loadGame);
document.getElementById("controls").addEventListener("click", showControlsPage);
backButton.addEventListener("click", showMainPage);
document.getElementById("about").addEventListener("click", showAboutPage);
aboutBackButton.addEventListener("click", showMainPage);
document.getElementById("metro-leave").addEventListener("click", closeMenu);
