const categories = {
  hotel_incentive: {
    label: "ホテル+出張インセンティブ",
    color: "#dc2626",
  },
  hotel_only: {
    label: "ホテルのみ",
    color: "#2563eb",
  },
  none: {
    label: "該当なし",
    color: "#6b7280",
  },
};

const categoryOrder = ["hotel_incentive", "hotel_only", "none"];
const storageKey = "standalone-kinki-trip-map-editor-v1";
const svgNs = "http://www.w3.org/2000/svg";
const data = window.TRIP_MAP_DATA;

let records = data.pins.map((pin) => ({ ...pin }));
let colors = Object.fromEntries(categoryOrder.map((key) => [key, categories[key].color]));
let selectedId = records[0]?.id || "";
let query = "";
let autoJudge = true;
const initialViewBox = [...data.viewBox];
let currentViewBox = [...initialViewBox];
let dragState = null;
let suppressNextClick = false;

const mapSvg = document.getElementById("mapSvg");
const pointList = document.getElementById("pointList");
const editor = document.getElementById("editor");
const legend = document.getElementById("legend");
const colorControls = document.getElementById("colorControls");
const searchInput = document.getElementById("searchInput");
const saveStatus = document.getElementById("saveStatus");
const pngButton = document.getElementById("pngButton");
const resetZoomButton = document.getElementById("resetZoomButton");
const zoomInButton = document.getElementById("zoomInButton");
const zoomOutButton = document.getElementById("zoomOutButton");

function categoryByDistance(distanceKm) {
  if (distanceKm >= 100) return "hotel_incentive";
  if (distanceKm >= 80) return "hotel_only";
  return "none";
}

function tripClassLabel(categoryKey) {
  return categories[categoryKey].label;
}

function save() {
  localStorage.setItem(storageKey, JSON.stringify({ records, colors, selectedId }));
  saveStatus.textContent = "保存済み";
  window.setTimeout(() => {
    saveStatus.textContent = "自動保存ON";
  }, 900);
}

function loadSaved() {
  const saved = localStorage.getItem(storageKey);
  if (!saved) return;
  try {
    const parsed = JSON.parse(saved);
    const overrides = new Map((parsed.records || []).map((record) => [record.id, record]));
    records = records.map((record) => ({ ...record, ...(overrides.get(record.id) || {}) }));
    colors = { ...colors, ...(parsed.colors || {}) };
    selectedId = parsed.selectedId || selectedId;
  } catch {
    localStorage.removeItem(storageKey);
  }
}

function createSvgElement(name, attributes = {}) {
  const element = document.createElementNS(svgNs, name);
  Object.entries(attributes).forEach(([key, value]) => {
    element.setAttribute(key, String(value));
  });
  return element;
}

function selectedRecord() {
  return records.find((record) => record.id === selectedId) || records[0];
}

function updateRecord(id, patch) {
  records = records.map((record) => (record.id === id ? { ...record, ...patch } : record));
  render();
  save();
}

function setSelected(id) {
  selectedId = id;
  render();
  save();
}

function applyViewBox() {
  mapSvg.setAttribute("viewBox", currentViewBox.join(" "));
}

function markerScale() {
  const zoomRatio = currentViewBox[2] / initialViewBox[2];
  return Math.max(0.26, Math.min(1, Math.pow(zoomRatio, 1.45)));
}

function markerTransform(record) {
  return `translate(${record.x} ${record.y}) scale(${markerScale()})`;
}

function updateMarkerScale() {
  mapSvg.querySelectorAll(".pin-group").forEach((group) => {
    const record = records.find((item) => item.id === group.dataset.id);
    if (record) group.setAttribute("transform", markerTransform(record));
  });
}

function clientToSvgDelta(dx, dy) {
  const rect = mapSvg.getBoundingClientRect();
  if (!rect.width || !rect.height) return [0, 0];
  return [(dx / rect.width) * currentViewBox[2], (dy / rect.height) * currentViewBox[3]];
}

function startDrag(event) {
  if (event.button !== 0) return;
  dragState = {
    startClientX: event.clientX,
    startClientY: event.clientY,
    lastClientX: event.clientX,
    lastClientY: event.clientY,
    moved: false,
  };
  mapSvg.classList.add("dragging");
  mapSvg.setPointerCapture(event.pointerId);
}

function dragMap(event) {
  if (!dragState) return;
  const dx = event.clientX - dragState.lastClientX;
  const dy = event.clientY - dragState.lastClientY;
  const totalDx = event.clientX - dragState.startClientX;
  const totalDy = event.clientY - dragState.startClientY;
  if (Math.hypot(totalDx, totalDy) > 4) dragState.moved = true;
  const [svgDx, svgDy] = clientToSvgDelta(dx, dy);
  currentViewBox = clampViewBox([
    currentViewBox[0] - svgDx,
    currentViewBox[1] - svgDy,
    currentViewBox[2],
    currentViewBox[3],
  ]);
  dragState.lastClientX = event.clientX;
  dragState.lastClientY = event.clientY;
  applyViewBox();
  updateMarkerScale();
}

function endDrag(event) {
  if (!dragState) return;
  suppressNextClick = dragState.moved;
  dragState = null;
  mapSvg.classList.remove("dragging");
  if (mapSvg.hasPointerCapture(event.pointerId)) {
    mapSvg.releasePointerCapture(event.pointerId);
  }
  if (suppressNextClick) {
    window.setTimeout(() => {
      suppressNextClick = false;
    }, 0);
  }
}

function clampViewBox(viewBox) {
  const [baseX, baseY, baseW, baseH] = initialViewBox;
  const minW = 120;
  const minH = 90;
  let [x, y, width, height] = viewBox;
  width = Math.min(Math.max(width, minW), baseW);
  height = Math.min(Math.max(height, minH), baseH);
  x = Math.min(Math.max(x, baseX), baseX + baseW - width);
  y = Math.min(Math.max(y, baseY), baseY + baseH - height);
  return [x, y, width, height];
}

function zoomMap(zoomFactor) {
  const [x, y, width, height] = currentViewBox;
  const pointerX = x + width / 2;
  const pointerY = y + height / 2;
  const nextWidth = width * zoomFactor;
  const nextHeight = height * zoomFactor;
  const nextX = pointerX - ((pointerX - x) / width) * nextWidth;
  const nextY = pointerY - ((pointerY - y) / height) * nextHeight;

  currentViewBox = clampViewBox([nextX, nextY, nextWidth, nextHeight]);
  applyViewBox();
  updateMarkerScale();
}

function resetZoom() {
  currentViewBox = [...initialViewBox];
  applyViewBox();
  updateMarkerScale();
}

function renderMap() {
  mapSvg.replaceChildren();
  applyViewBox();

  mapSvg.appendChild(createSvgElement("rect", { width: 1600, height: 1200, class: "water" }));

  const prefectures = createSvgElement("g");
  data.paths.forEach((path) => {
    const pathElement = createSvgElement("path", { d: path.d, class: "prefecture" });
    const title = createSvgElement("title");
    title.textContent = path.prefecture;
    pathElement.appendChild(title);
    prefectures.appendChild(pathElement);
  });
  mapSvg.appendChild(prefectures);

  const labels = createSvgElement("g");
  data.prefectureLabels.forEach((label) => {
    const text = createSvgElement("text", {
      x: label.x,
      y: label.y,
      class: "prefecture-label",
    });
    text.textContent = label.prefecture;
    labels.appendChild(text);
  });
  mapSvg.appendChild(labels);

  const pins = createSvgElement("g");
  records.forEach((record) => {
    const isSelected = record.id === selectedId;
    const group = createSvgElement("g", {
      class: `pin-group${isSelected ? " selected" : ""}`,
      transform: markerTransform(record),
      tabindex: 0,
      role: "button",
      "data-id": record.id,
    });
    group.addEventListener("pointerdown", (event) => {
      event.stopPropagation();
    });
    group.addEventListener("click", (event) => {
      if (suppressNextClick) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      setSelected(record.id);
    });
    group.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") setSelected(record.id);
    });

    const labelHitWidth = Math.max(30, record.municipality.length * 9 + 8);
    group.appendChild(createSvgElement("circle", {
      r: 10,
      class: "pin-hit-area",
    }));
    group.appendChild(createSvgElement("rect", {
      x: 3,
      y: -17,
      width: labelHitWidth,
      height: 18,
      rx: 3,
      class: "pin-hit-area",
    }));
    group.appendChild(createSvgElement("line", {
      y1: 3,
      y2: 8,
      stroke: colors[record.category],
      "stroke-width": 1.2,
    }));
    group.appendChild(createSvgElement("circle", {
      r: isSelected ? 4.5 : 3,
      fill: colors[record.category],
      stroke: "#111827",
      "stroke-width": isSelected ? 2 : 0.7,
    }));
    const label = createSvgElement("text", { x: 5, y: -4, class: "pin-label" });
    label.textContent = record.municipality;
    group.appendChild(label);

    const title = createSvgElement("title");
    title.textContent = `${record.officeName} / ${tripClassLabel(record.category)} / ${Number(record.distanceKm).toFixed(1)}km`;
    group.appendChild(title);
    pins.appendChild(group);
  });
  mapSvg.appendChild(pins);
}

function renderColors() {
  colorControls.replaceChildren();
  categoryOrder.forEach((key) => {
    const row = document.createElement("label");
    row.className = "color-row";
    row.innerHTML = `
      <span class="dot" style="background:${colors[key]}"></span>
      <span>${categories[key].label}</span>
      <input type="color" value="${colors[key]}" aria-label="${categories[key].label}の色">
    `;
    row.querySelector("input").addEventListener("input", (event) => {
      colors[key] = event.target.value;
      render();
      save();
    });
    colorControls.appendChild(row);
  });
}

function renderList() {
  const needle = query.trim().toLowerCase();
  const filtered = records.filter((record) => {
    if (!needle) return true;
    return `${record.prefecture} ${record.officeName} ${record.municipality} ${record.tripClass}`.toLowerCase().includes(needle);
  });

  pointList.replaceChildren();
  filtered.forEach((record) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `point-button${record.id === selectedId ? " active" : ""}`;
    button.innerHTML = `
      <span class="dot" style="background:${colors[record.category]}"></span>
      <span class="point-name">${record.municipality}</span>
      <span class="point-distance">${Number(record.distanceKm).toFixed(1)}km</span>
    `;
    button.addEventListener("click", () => setSelected(record.id));
    pointList.appendChild(button);
  });
}

function renderLegend() {
  const counts = records.reduce((acc, record) => {
    acc[record.category] += 1;
    return acc;
  }, { hotel_incentive: 0, hotel_only: 0, none: 0 });

  legend.replaceChildren();
  categoryOrder.forEach((key) => {
    const item = document.createElement("div");
    item.className = "legend-item";
    item.innerHTML = `
      <span class="dot" style="background:${colors[key]}"></span>
      <span>${categories[key].label}</span>
      <strong>${counts[key]}</strong>
    `;
    legend.appendChild(item);
  });
}

function renderEditor() {
  const record = selectedRecord();
  if (!record) return;
  editor.innerHTML = `
    <div class="selected-header">
      <p>${record.prefecture}</p>
      <h2>${record.municipality}</h2>
      <span>${record.officeName}</span>
    </div>

    <label class="field">
      <span>距離 (km)</span>
      <input id="distanceInput" type="number" min="0" step="0.1" value="${record.distanceKm}">
    </label>

    <label class="check-row">
      <input id="autoJudgeInput" type="checkbox" ${autoJudge ? "checked" : ""}>
      <span>距離変更時に区分を自動判定</span>
    </label>

    <label class="field">
      <span>出張区分</span>
      <select id="categorySelect">
        ${categoryOrder.map((key) => `<option value="${key}" ${record.category === key ? "selected" : ""}>${categories[key].label}</option>`).join("")}
      </select>
    </label>

    <div class="readout">
      <span>緯度 ${record.lat}</span>
      <span>経度 ${record.lon}</span>
      <span>所要時間 ${record.travelMinutes}分</span>
    </div>

    <div class="actions">
      <button type="button" id="judgeButton">距離で判定</button>
      <button type="button" id="exportButton">JSON出力</button>
      <button type="button" id="resetButton">初期化</button>
    </div>
  `;

  document.getElementById("distanceInput").addEventListener("input", (event) => {
    const distanceKm = Number(event.target.value);
    if (!Number.isFinite(distanceKm)) return;
    const patch = { distanceKm };
    if (autoJudge) {
      patch.category = categoryByDistance(distanceKm);
      patch.tripClass = tripClassLabel(patch.category);
    }
    updateRecord(record.id, patch);
  });

  document.getElementById("autoJudgeInput").addEventListener("change", (event) => {
    autoJudge = event.target.checked;
  });

  document.getElementById("categorySelect").addEventListener("change", (event) => {
    autoJudge = false;
    updateRecord(record.id, {
      category: event.target.value,
      tripClass: tripClassLabel(event.target.value),
    });
  });

  document.getElementById("judgeButton").addEventListener("click", () => {
    const nextCategory = categoryByDistance(Number(record.distanceKm));
    updateRecord(record.id, {
      category: nextCategory,
      tripClass: tripClassLabel(nextCategory),
    });
  });
  document.getElementById("exportButton").addEventListener("click", exportJson);
  document.getElementById("resetButton").addEventListener("click", resetAll);
}

function exportJson() {
  const blob = new Blob([JSON.stringify({ records, colors }, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "kinki-trip-map-edits.json";
  link.click();
  URL.revokeObjectURL(url);
}

function svgStyles() {
  return `
    .water{fill:#e9f3f8}
    .prefecture{fill:#fbfdf9;stroke:#aab8c6;stroke-width:1.3;vector-effect:non-scaling-stroke}
    .prefecture-label{fill:#6b7c93;font-size:24px;font-weight:800;text-anchor:middle;dominant-baseline:central;font-family:"Yu Gothic","YuGothic","Hiragino Sans",Meiryo,sans-serif}
    .pin-label{fill:#111827;stroke:#fff;stroke-width:2.8px;paint-order:stroke;font-size:8px;font-weight:800;font-family:"Yu Gothic","YuGothic","Hiragino Sans",Meiryo,sans-serif}
    .pin-group{opacity:.94}
    .pin-group.selected .pin-label{font-size:11px}
  `;
}

function downloadPng() {
  const clone = mapSvg.cloneNode(true);
  clone.setAttribute("xmlns", svgNs);
  clone.setAttribute("width", "2400");
  clone.setAttribute("height", "1800");
  clone.setAttribute("viewBox", currentViewBox.join(" "));
  clone.querySelectorAll(".pin-hit-area").forEach((element) => element.remove());

  const style = document.createElementNS(svgNs, "style");
  style.textContent = svgStyles();
  clone.insertBefore(style, clone.firstChild);

  const svgText = new XMLSerializer().serializeToString(clone);
  const svgBlob = new Blob([svgText], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(svgBlob);
  const image = new Image();

  image.onload = () => {
    const canvas = document.createElement("canvas");
    canvas.width = 2400;
    canvas.height = 1800;
    const context = canvas.getContext("2d");
    context.fillStyle = "#e9f3f8";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    URL.revokeObjectURL(url);

    canvas.toBlob((blob) => {
      if (!blob) return;
      const pngUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      const timestamp = new Date().toISOString().slice(0, 10);
      link.href = pngUrl;
      link.download = `trip-map-${timestamp}.png`;
      link.click();
      URL.revokeObjectURL(pngUrl);
    }, "image/png");
  };

  image.onerror = () => {
    URL.revokeObjectURL(url);
    alert("PNG保存に失敗しました。もう一度お試しください。");
  };

  image.src = url;
}

function resetAll() {
  records = data.pins.map((pin) => ({ ...pin }));
  colors = Object.fromEntries(categoryOrder.map((key) => [key, categories[key].color]));
  selectedId = records[0]?.id || "";
  localStorage.removeItem(storageKey);
  render();
}

function render() {
  renderMap();
  renderColors();
  renderList();
  renderLegend();
  renderEditor();
}

searchInput.addEventListener("input", (event) => {
  query = event.target.value;
  renderList();
});
mapSvg.addEventListener("pointerdown", startDrag);
mapSvg.addEventListener("pointermove", dragMap);
mapSvg.addEventListener("pointerup", endDrag);
mapSvg.addEventListener("pointercancel", endDrag);
zoomInButton.addEventListener("click", () => zoomMap(0.78));
zoomOutButton.addEventListener("click", () => zoomMap(1.22));
resetZoomButton.addEventListener("click", resetZoom);
pngButton.addEventListener("click", downloadPng);

loadSaved();
render();
