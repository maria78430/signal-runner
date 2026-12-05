const SIZE = 4;
const SHIFT_SECONDS = 8;

const boardElement = document.querySelector("#board");
const levelElement = document.querySelector("#levelNumber");
const movesElement = document.querySelector("#moves");
const shiftTimerElement = document.querySelector("#shiftTimer");
const scoreElement = document.querySelector("#score");
const toastElement = document.querySelector("#toast");
const dialog = document.querySelector("#gameDialog");
const pauseButton = document.querySelector("#pauseButton");
const soundButton = document.querySelector("#soundButton");
const primaryButton = document.querySelector("#primaryButton");
const secondaryButton = document.querySelector("#secondaryButton");

let level = 1;
let moves = 0;
let score = Number(localStorage.getItem("signalRunnerScore") || 0);
let collectedCores = new Set();
let grid = [];
let paused = false;
let completed = false;
let soundEnabled = true;
let shiftRemaining = SHIFT_SECONDS;
let lastFrame = performance.now();
let toastTimer;
let audioContext;

const paths = {
  end: [ [1, 1, 1, 1], [1, 1, 1, 1] ]
};

function seededRandom(seed) {
  let value = seed % 2147483647;
  if (value <= 0) value += 2147483646;
  return () => (value = value * 16807 % 2147483647) / 2147483647;
}

function makePipe(type, rotation) {
  const base = {
    straight: '<path d="M50 0V100"/>',
    corner: '<path d="M50 100V50H100"/>',
    tee: '<path d="M50 100V50H100M50 50H0"/>',
    cross: '<path d="M50 0V100M0 50H100"/>'
  };
  return `<svg viewBox="0 0 100 100" aria-hidden="true"><path class="pipe" d="${base[type].match(/d="([^"]+)"/)[1]}"/></svg>`;
}

function generateLevel(levelNumber) {
  const random = seededRandom(levelNumber * 7919 + 17);
  const newGrid = [];
  const types = ["straight", "corner", "tee", "cross"];

  for (let row = 0; row < SIZE; row++) {
    newGrid[row] = [];
    for (let col = 0; col < SIZE; col++) {
      let type = types[Math.floor(random() * types.length)];
      if (levelNumber > 2 && random() > 0.82) type = "cross";
      newGrid[row][col] = {
        type,
        rotation: Math.floor(random() * 4),
        solvedRotation: 0,
        row,
        col
      };
    }
  }

  const route = [];
  let row = SIZE - 1;
  let col = 0;
  route.push([row, col]);
  while (col < SIZE - 1) {
    col++;
    route.push([row, col]);
  }
  while (row > 0) {
    row--;
    route.push([row, col]);
  }

  for (let i = 0; i < route.length; i++) {
    const [r, c] = route[i];
    const directions = [];
    const neighbors = [];
    if (i > 0) neighbors.push(route[i - 1]);
    if (i < route.length - 1) neighbors.push(route[i + 1]);

    for (const [nr, nc] of neighbors) {
      if (nr < r) directions.push("up");
      if (nr > r) directions.push("down");
      if (nc < c) directions.push("left");
      if (nc > c) directions.push("right");
    }
    if (i === 0) directions.push("right");
    if (i === route.length - 1) directions.push("left");
    const uniqueDirections = [...new Set(directions)];

    newGrid[r][c].type = uniqueDirections.length > 2
      ? "tee"
      : uniqueDirections.includes("left") && uniqueDirections.includes("right")
        ? "straight"
        : uniqueDirections.includes("up") && uniqueDirections.includes("down")
          ? "straight"
          : "corner";
    newGrid[r][c].solvedRotation = getSolvedRotation(newGrid[r][c].type, uniqueDirections);
  }

  const corePositions = [
    route[Math.floor(route.length * 0.45)],
    route[Math.floor(route.length * 0.72)],
    route[Math.max(1, route.length - 2)]
  ];

  const uniqueCorePositions = [...new Set(corePositions.map(([r, c]) => `${r},${c}`))]
    .slice(0, 3)
    .map((key) => key.split(",").map(Number));

  while (uniqueCorePositions.length < 3) {
    const r = Math.floor(random() * SIZE);
    const c = Math.floor(random() * SIZE);
    const key = `${r},${c}`;
    if (!uniqueCorePositions.some(([cr, cc]) => cr === r && cc === c) &&
        !route.some(([rr, cc]) => rr === r && cc === c)) {
      uniqueCorePositions.push([r, c]);
    }
  }

  newGrid.forEach((rowTiles) => rowTiles.forEach((tile) => {
    tile.rotation = (tile.rotation + 1 + Math.floor(random() * 3)) % 4;
  }));

  return { grid: newGrid, cores: uniqueCorePositions };
}

function setTileForDirection(tile, incomingDirection, row, col) {
  let dirs;
  if (row === SIZE - 1 && col === 0) {
    dirs = ["right"];
  } else if (row === 0 && col === SIZE - 1) {
    dirs = ["left", "down"];
  } else {
    dirs = incomingDirection === "right" || incomingDirection === "left"
      ? ["left", "right"]
      : ["up", "down"];
  }

  tile.type = dirs.length === 2 && dirs[0] !== dirs[1] &&
    ((dirs.includes("left") && dirs.includes("right")) || (dirs.includes("up") && dirs.includes("down")))
    ? "straight"
    : "corner";
  tile.solvedRotation = getSolvedRotation(tile.type, dirs);
  tile.rotation = tile.solvedRotation;
}

function getSolvedRotation(type, dirs) {
  if (type === "straight") {
    if (dirs.includes("left") && dirs.includes("right")) return 0;
    if (dirs.includes("left") && dirs.length === 1) return 0;
    if (dirs.includes("right") && dirs.length === 1) return 0;
    return 1;
  }
  if (type === "corner") {
    if (dirs.includes("up") && dirs.includes("right")) return 0;
    if (dirs.includes("right") && dirs.includes("down")) return 1;
    if (dirs.includes("down") && dirs.includes("left")) return 2;
    if (dirs.includes("left") && dirs.includes("up")) return 3;
  }
  return 0;
}

function render() {
  boardElement.innerHTML = "";
  for (let row = 0; row < SIZE; row++) {
    for (let col = 0; col < SIZE; col++) {
      const tile = grid[row][col];
      const button = document.createElement("button");
      button.type = "button";
      button.className = "tile";
      button.dataset.row = row;
      button.dataset.col = col;
      button.setAttribute("aria-label", `Rotate tile at row ${row + 1}, column ${col + 1}`);
      button.style.setProperty("--rotation", `${tile.rotation * 90}deg`);
      button.innerHTML = makePipe(tile.type, tile.rotation);
      if (tile.signal) button.classList.add("signal");

      const coreIndex = cores.findIndex(([r, c]) => r === row && c === col);
      if (coreIndex >= 0) {
        button.classList.add("core-tile");
        if (collectedCores.has(`${row},${col}`)) button.classList.add("collected");
      }

      if (row === SIZE - 1 && col === 0) {
        const endpoint = document.createElement("span");
        endpoint.className = "endpoint source";
        endpoint.style.left = "-5px";
        endpoint.style.top = "calc(50% - 6px)";
        button.appendChild(endpoint);
      }
      if (row === 0 && col === SIZE - 1) {
        const endpoint = document.createElement("span");
        endpoint.className = "endpoint target";
        endpoint.style.right = "-5px";
        endpoint.style.top = "calc(50% - 6px)";
        button.appendChild(endpoint);
      }

      button.addEventListener("click", () => rotateTile(row, col));
      boardElement.appendChild(button);
    }
  }
  updateConnections();
}

function directionsFor(tile) {
  const rotation = ((tile.rotation % 4) + 4) % 4;
  const sets = {
    straight: [["up", "down"], ["left", "right"], ["up", "down"], ["left", "right"]],
    corner: [["up", "right"], ["right", "down"], ["down", "left"], ["left", "up"]],
    tee: [["up", "left", "right"], ["up", "right", "down"], ["left", "right", "down"], ["up", "left", "down"]],
    cross: [["up", "right", "down", "left"], ["up", "right", "down", "left"], ["up", "right", "down", "left"], ["up", "right", "down", "left"]]
  };
  return sets[tile.type][rotation];
}

function updateConnections() {
  document.querySelectorAll(".tile").forEach((tile) => tile.classList.remove("connected"));
  const visited = new Set();
  const queue = [[SIZE - 1, 0]];
  visited.add(`${SIZE - 1},0`);

  while (queue.length) {
    const [row, col] = queue.shift();
    const tile = grid[row]?.[col];
    if (!tile) continue;
    const tileElement = boardElement.querySelector(`[data-row="${row}"][data-col="${col}"]`);
    tileElement?.classList.add("connected");

    const directions = directionsFor(tile);
    for (const direction of directions) {
      const deltas = { up: [-1, 0], right: [0, 1], down: [1, 0], left: [0, -1] };
      const [dr, dc] = deltas[direction];
      const nr = row + dr;
      const nc = col + dc;
      if (nr < 0 || nr >= SIZE || nc < 0 || nc >= SIZE) continue;
      const neighbor = grid[nr][nc];
      const opposite = { up: "down", down: "up", left: "right", right: "left" }[direction];
      const key = `${nr},${nc}`;
      if (directionsFor(neighbor).includes(opposite) && !visited.has(key)) {
        visited.add(key);
        queue.push([nr, nc]);
      }
    }
  }

  if (visited.has(`0,${SIZE - 1}`)) collectCores();
}

function collectCores() {
  if (completed) return;
  for (const [r, c] of cores) {
    if (isCoreConnected(r, c) && !collectedCores.has(`${r},${c}`)) {
      collectedCores.add(`${r},${c}`);
      playTone(620, 0.08);
    }
  }
  document.querySelectorAll(".core").forEach((core, index) => {
    core.classList.toggle("filled", index < collectedCores.size);
  });
  document.querySelectorAll(".core-tile").forEach((tile) => {
    const key = `${tile.dataset.row},${tile.dataset.col}`;
    tile.classList.toggle("collected", collectedCores.has(key));
  });
  if (collectedCores.size === cores.length) completeLevel();
}

function isCoreConnected(row, col) {
  const tileElement = boardElement.querySelector(`[data-row="${row}"][data-col="${col}"]`);
  return tileElement?.classList.contains("connected");
}

function rotateTile(row, col) {
  if (paused || completed) return;
  grid[row][col].rotation = (grid[row][col].rotation + 1) % 4;
  moves++;
  movesElement.textContent = moves;
  score = Math.max(0, score - 1);
  scoreElement.textContent = score;
  localStorage.setItem("signalRunnerScore", score);
  playTone(300 + grid[row][col].rotation * 70, 0.025);
  const tile = boardElement.querySelector(`[data-row="${row}"][data-col="${col}"]`);
  tile.style.setProperty("--rotation", `${grid[row][col].rotation * 90}deg`);
  updateConnections();
}

function shiftLane() {
  if (paused || completed) return;
  const row = Math.floor(seededRandom(level * 100 + moves)( ) * SIZE);
  const first = grid[row].shift();
  grid[row].push(first);
  grid.forEach((rowTiles) => rowTiles.forEach((tile, col) => {
    tile.col = col;
  }));
  collectedCores.clear();
  document.querySelectorAll(".core").forEach((core) => core.classList.remove("filled"));
  showToast(`Lane ${row + 1} shifted`);
  playTone(180, 0.12);
  render();
  document.querySelectorAll(".tile").forEach((tile) => tile.classList.add("shifted"));
}

function completeLevel() {
  completed = true;
  const bonus = Math.max(100, 500 - moves * 10);
  score += bonus;
  scoreElement.textContent = score;
  localStorage.setItem("signalRunnerScore", score);
  document.querySelector("#dialogEyebrow").textContent = "Circuit complete";
  document.querySelector("#dialogTitle").textContent = `Level ${level} restored`;
  document.querySelector("#dialogText").textContent = `All 3 cores recovered in ${moves} moves. Bonus: +${bonus}`;
  primaryButton.textContent = level >= 30 ? "Play endless" : "Next level";
  secondaryButton.textContent = "Replay";
  dialog.showModal();
  playTone(740, 0.12);
  setTimeout(() => playTone(920, 0.16), 100);
}

function resetLevel(incrementLevel = false) {
  if (incrementLevel) level = level >= 30 ? 1 : level + 1;
  const generated = generateLevel(level);
  grid = generated.grid;
  cores = generated.cores;
  moves = 0;
  collectedCores = new Set();
  completed = false;
  paused = false;
  shiftRemaining = SHIFT_SECONDS;
  levelElement.textContent = String(level).padStart(2, "0");
  movesElement.textContent = "0";
  shiftTimerElement.textContent = SHIFT_SECONDS.toFixed(1);
  pauseButton.textContent = "II";
  document.querySelectorAll(".core").forEach((core) => core.classList.remove("filled"));
  dialog.close();
  render();
}

function showToast(message) {
  toastElement.textContent = message;
  toastElement.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastElement.classList.remove("show"), 1200);
}

function playTone(frequency, duration) {
  if (!soundEnabled) return;
  try {
    audioContext ||= new (window.AudioContext || window.webkitAudioContext)();
    const oscillator = audioContext.createOscillator();
    const gain = audioContext.createGain();
    oscillator.type = "sine";
    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(0.025, audioContext.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audioContext.currentTime + duration);
    oscillator.connect(gain).connect(audioContext.destination);
    oscillator.start();
    oscillator.stop(audioContext.currentTime + duration);
  } catch (_) {}
}

pauseButton.addEventListener("click", () => {
  paused = !paused;
  pauseButton.textContent = paused ? "▶" : "II";
  if (paused) {
    document.querySelector("#dialogEyebrow").textContent = "System";
    document.querySelector("#dialogTitle").textContent = "Paused";
    document.querySelector("#dialogText").textContent = "The circuit is frozen.";
    primaryButton.textContent = "Resume";
    secondaryButton.textContent = "Restart";
    dialog.showModal();
  } else {
    dialog.close();
  }
});

soundButton.addEventListener("click", () => {
  soundEnabled = !soundEnabled;
  soundButton.textContent = soundEnabled ? "SND" : "OFF";
});

primaryButton.addEventListener("click", () => {
  if (paused) {
    paused = false;
    pauseButton.textContent = "II";
    dialog.close();
  } else {
    resetLevel(true);
  }
});

secondaryButton.addEventListener("click", () => resetLevel(false));

scoreElement.textContent = score;

function frame(now) {
  const delta = (now - lastFrame) / 1000;
  lastFrame = now;
  if (!paused && !completed) {
    shiftRemaining -= delta;
    if (shiftRemaining <= 0) {
      shiftLane();
      shiftRemaining = SHIFT_SECONDS;
    }
    shiftTimerElement.textContent = Math.max(0, shiftRemaining).toFixed(1);
  }
  requestAnimationFrame(frame);
}

let cores = [];
resetLevel(false);
requestAnimationFrame(frame);
