// ==============================================================================
// MapStudio Pro v3 — Per-Stage Village Connect Path Modal Editor
// Modes: Move Map | Tap Road (Local-Only OSRM Splice) | Draw Bypass (Pure Client Smooth)
// ==============================================================================

let activeCleanup = null;

function dedupeCoords(coords) {
  if (!Array.isArray(coords) || coords.length < 2) return coords || [];
  const out = [[coords[0][0], coords[0][1]]];
  for (let i = 1; i < coords.length; i++) {
    const prev = out[out.length - 1];
    const cur = coords[i];
    if (!cur || cur.length < 2) continue;
    if (Math.abs(cur[0] - prev[0]) > 1e-7 || Math.abs(cur[1] - prev[1]) > 1e-7) {
      out.push([cur[0], cur[1]]);
    }
  }
  return out;
}

function getTurf() {
  return typeof window !== 'undefined' ? window.turf : null;
}

function haversineKmLocal(lat1, lng1, lat2, lng2) {
  const R = 6371;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function lineLengthKm(coords) {
  if (!Array.isArray(coords) || coords.length < 2) return 0;
  const t = getTurf();
  if (t) {
    try {
      return t.length(t.lineString(coords), { units: 'kilometers' });
    } catch {}
  }
  let sum = 0;
  for (let i = 1; i < coords.length; i++) {
    sum += haversineKmLocal(coords[i - 1][1], coords[i - 1][0], coords[i][1], coords[i][0]);
  }
  return sum;
}

async function fetchOsrmRoutes(points, alternatives = false) {
  const coordStr = points.map((p) => `${p[0]},${p[1]}`).join(';');
  const url = `https://router.project-osrm.org/route/v1/driving/${coordStr}?overview=full&geometries=geojson${alternatives ? '&alternatives=true' : ''}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error('OSRM failed');
  const data = await res.json();
  if (!data || !Array.isArray(data.routes) || !data.routes.length) return [];
  return data.routes
    .map((r) => r?.geometry?.coordinates)
    .filter((c) => Array.isArray(c) && c.length >= 2);
}

// Trim accidental overshoot tails on BOTH ends where stroke touched Start/End pin (<=28m) or blue route (<=22m)
function trimStrokeOvershoot(rawStroke, activeLine, startCoord, endCoord) {
  const t = getTurf();
  if (!t || !Array.isArray(rawStroke) || rawStroke.length < 4) return rawStroke;

  const distToTargetsKm = (ptCoord) => {
    const dStart = haversineKmLocal(ptCoord[1], ptCoord[0], startCoord[1], startCoord[0]);
    const dEnd = haversineKmLocal(ptCoord[1], ptCoord[0], endCoord[1], endCoord[0]);
    let dRoute = Infinity;
    try {
      const snap = t.nearestPointOnLine(activeLine, t.point(ptCoord), { units: 'kilometers' });
      dRoute = Number(snap?.properties?.dist ?? Infinity);
    } catch {}
    return { dStart, dEnd, dRoute };
  };

  const isHit = (d) => d.dStart <= 0.028 || d.dEnd <= 0.028 || d.dRoute <= 0.022;
  const minDist = (d) => Math.min(d.dStart, d.dEnd, d.dRoute);

  const n = rawStroke.length;
  const dists = rawStroke.map(distToTargetsKm);

  // 1. Head overshoot trim (first 40% of stroke): if stroke crosses a target cleanly, start at closest contact
  let startIdx = 0;
  const headLimit = Math.max(1, Math.floor(n * 0.4));
  let headBestIdx = -1;
  let headBestDist = Infinity;
  let headSawHit = false;
  for (let i = 0; i <= headLimit; i++) {
    if (isHit(dists[i])) {
      headSawHit = true;
      const md = minDist(dists[i]);
      if (md <= headBestDist) {
        headBestDist = md;
        headBestIdx = i;
      }
    } else if (headSawHit) {
      break; // Left the initial contact zone
    }
  }
  if (headBestIdx > 0 && headBestIdx < n - 2) {
    startIdx = headBestIdx;
  }

  // 2. Tail overshoot trim (last 40% of stroke): if stroke hits a target and slips past it, cut extra tail
  let endIdx = n - 1;
  const tailStart = Math.min(n - 2, Math.max(startIdx + 2, Math.floor(n * 0.6)));
  let tailBestIdx = -1;
  let tailBestDist = Infinity;
  let tailSawHit = false;
  for (let i = tailStart; i < n; i++) {
    if (isHit(dists[i])) {
      tailSawHit = true;
      const md = minDist(dists[i]);
      if (md <= tailBestDist) {
        tailBestDist = md;
        tailBestIdx = i;
      }
    } else if (tailSawHit) {
      // Stroke already touched target and drifted past it — stop scanning and trim here!
      break;
    }
  }
  if (tailBestIdx > startIdx + 1 && tailBestIdx < n - 1) {
    endIdx = tailBestIdx;
  }

  const trimmed = rawStroke.slice(startIdx, endIdx + 1);
  return trimmed.length >= 2 ? trimmed : rawStroke;
}

export function openPathEditor({ start, end, mode = 'road', initialCoords = null, onSave, toast }) {
  if (activeCleanup) {
    try { activeCleanup(); } catch {}
    activeCleanup = null;
  }

  const notify = typeof toast === 'function' ? toast : () => {};
  const modal = document.getElementById('path-editor-modal');
  const mapEl = document.getElementById('path-editor-map');
  const titleEl = document.getElementById('pe-stage-title');
  const distEl = document.getElementById('pe-dist-pill');
  const helperEl = document.getElementById('pe-helper-banner');
  const altBar = document.getElementById('pe-alt-chips');
  const btnCancel = document.getElementById('pe-btn-cancel');
  const btnSave = document.getElementById('pe-btn-save');
  const btnUndo = document.getElementById('pe-btn-undo');
  const btnReset = document.getElementById('pe-btn-reset');
  const btnMove = document.getElementById('pe-mode-move');
  const btnTap = document.getElementById('pe-mode-tap');
  const btnDraw = document.getElementById('pe-mode-draw');

  if (!modal || !mapEl || typeof window.maplibregl === 'undefined') {
    notify('⚠️ Path Editor load nahi ho saka');
    return;
  }

  const startCoord = [Number(start.lng), Number(start.lat)];
  const endCoord = [Number(end.lng), Number(end.lat)];
  if (!Number.isFinite(startCoord[0]) || !Number.isFinite(startCoord[1]) || !Number.isFinite(endCoord[0]) || !Number.isFinite(endCoord[1])) {
    notify('⚠️ Pehle valid Start aur End location set karein');
    return;
  }

  if (titleEl) {
    titleEl.textContent = `${start.name || 'Start'} → ${end.name || 'End'}`;
  }

  modal.classList.remove('hidden');
  mapEl.innerHTML = '';

  let editorMode = 'move'; // 'move' | 'tap' | 'draw'
  let activeCoords = Array.isArray(initialCoords) && initialCoords.length >= 2
    ? dedupeCoords(initialCoords)
    : [startCoord, endCoord];
  let altRoutes = [];
  let selectedAltIdx = -1;
  let routeHistory = [];
  let isCustom = Boolean(Array.isArray(initialCoords) && initialCoords.length >= 2);
  let busyOsrm = false;
  let ctrlHeld = false;
  let isDrawing = false;
  let drawPoints = [];
  let lastDrawPx = null;

  const editorMap = new window.maplibregl.Map({
    container: mapEl,
    style: {
      version: 8,
      sources: {
        'pe-google-hybrid': {
          type: 'raster',
          tiles: [
            'https://mt0.google.com/vt/lyrs=y&hl=hi&x={x}&y={y}&z={z}',
            'https://mt1.google.com/vt/lyrs=y&hl=hi&x={x}&y={y}&z={z}',
            'https://mt2.google.com/vt/lyrs=y&hl=hi&x={x}&y={y}&z={z}'
          ],
          tileSize: 256,
          maxzoom: 20
        }
      },
      layers: [
        { id: 'pe-bg', type: 'background', paint: { 'background-color': '#0b1222' } },
        { id: 'pe-google-hybrid-layer', type: 'raster', source: 'pe-google-hybrid', minzoom: 0, maxzoom: 22 }
      ]
    },
    center: [(startCoord[0] + endCoord[0]) / 2, (startCoord[1] + endCoord[1]) / 2],
    zoom: 12,
    attributionControl: false
  });

  // Start (green) & End (red) markers
  const mkEl = (bg, label) => {
    const d = document.createElement('div');
    d.className = 'pe-pin-marker';
    d.innerHTML = `<span class="pe-pin-dot" style="background:${bg};"></span><span class="pe-pin-lbl">${label}</span>`;
    return d;
  };
  new window.maplibregl.Marker({ element: mkEl('#22c55e', start.name || 'Start'), anchor: 'bottom' })
    .setLngLat(startCoord)
    .addTo(editorMap);
  new window.maplibregl.Marker({ element: mkEl('#ef4444', end.name || 'End'), anchor: 'bottom' })
    .setLngLat(endCoord)
    .addTo(editorMap);

  const fitMapToCoords = (coords) => {
    if (!Array.isArray(coords) || coords.length < 2) return;
    const bounds = new window.maplibregl.LngLatBounds(coords[0], coords[0]);
    for (const c of coords) bounds.extend(c);
    bounds.extend(startCoord);
    bounds.extend(endCoord);
    try {
      editorMap.fitBounds(bounds, { padding: 56, maxZoom: 16.5, duration: 350 });
    } catch {}
  };

  const renderAltChips = () => {
    if (!altBar) return;
    altBar.innerHTML = '';
    if (!altRoutes.length) return;
    altRoutes.forEach((rt, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `pe-alt-chip ${selectedAltIdx === idx ? 'active' : ''}`;
      const km = lineLengthKm(rt).toFixed(1);
      btn.textContent = `Route ${idx + 1} (${km} km)`;
      btn.addEventListener('click', () => {
        routeHistory.push(activeCoords.map((c) => [c[0], c[1]]));
        activeCoords = dedupeCoords(rt);
        selectedAltIdx = idx;
        isCustom = idx > 0;
        updateRouteDisplay();
        notify(`✓ Route ${idx + 1} select ho gaya`);
      });
      altBar.appendChild(btn);
    });
  };

  const updateRouteDisplay = () => {
    const activeSrc = editorMap.getSource('pe-active');
    if (activeSrc) {
      activeSrc.setData({
        type: 'Feature',
        properties: {},
        geometry: { type: 'LineString', coordinates: activeCoords }
      });
    }
    const altsSrc = editorMap.getSource('pe-alts');
    if (altsSrc) {
      const features = altRoutes
        .map((rt, idx) => (idx === selectedAltIdx ? null : {
          type: 'Feature',
          properties: { idx },
          geometry: { type: 'LineString', coordinates: rt }
        }))
        .filter(Boolean);
      altsSrc.setData({ type: 'FeatureCollection', features });
    }
    if (distEl) {
      distEl.textContent = `कुल दूरी: ${lineLengthKm(activeCoords).toFixed(2)} km`;
    }
    if (btnUndo) {
      btnUndo.disabled = routeHistory.length === 0;
    }
    renderAltChips();
  };

  const updateLiveDrawLine = (pts) => {
    const drawSrc = editorMap.getSource('pe-draw');
    if (!drawSrc) return;
    drawSrc.setData({
      type: 'Feature',
      properties: {},
      geometry: { type: 'LineString', coordinates: pts.length >= 2 ? pts : [] }
    });
  };

  const applyEditorMode = (nextMode) => {
    editorMode = nextMode;
    [btnMove, btnTap, btnDraw].forEach((b) => b && b.classList.remove('active'));
    const canvas = editorMap.getCanvas();
    if (nextMode === 'move') {
      btnMove?.classList.add('active');
      editorMap.dragPan.enable();
      editorMap.doubleClickZoom.enable();
      if (canvas) canvas.style.cursor = 'grab';
      if (helperEl) helperEl.textContent = '✋ Move Map: नक्शा खिसकाएँ या ज़ूम करें — रास्ता जोड़ने के लिए Tap Road या Draw Bypass चुनें';
    } else if (nextMode === 'tap') {
      btnTap?.classList.add('active');
      editorMap.dragPan.enable();
      editorMap.doubleClickZoom.disable();
      if (canvas) canvas.style.cursor = 'pointer';
      if (helperEl) helperEl.textContent = '🛣️ Tap Road: किसी वैकल्पिक (dashed) रास्ते या नज़दीकी सड़क पर टैप करें — पीछे का रास्ता सुरक्षित रहेगा';
    } else if (nextMode === 'draw') {
      btnDraw?.classList.add('active');
      if (!ctrlHeld) editorMap.dragPan.disable();
      editorMap.doubleClickZoom.disable();
      if (canvas) canvas.style.cursor = ctrlHeld ? 'grab' : 'crosshair';
      if (helperEl) helperEl.textContent = '✏️ Draw Bypass: नीली लाइन या पिन से गाँव की गली खींचें (नक्शा खिसकाने के लिए Ctrl दबाएँ)';
    }
  };

  // Mode 2: Tap Road (Alternative select OR Local-Only OSRM Splice)
  const handleTapRoad = async (lngLat) => {
    if (busyOsrm) return;
    const t = getTurf();
    if (!t) {
      notify('⚠️ Turf.js load nahi hua');
      return;
    }
    const clickCoord = [lngLat.lng, lngLat.lat];
    const clickPt = t.point(clickCoord);

    // A) Check if user tapped on a loaded alternative dashed route (<= 0.12 km)
    let bestAltIdx = -1;
    let bestAltDist = Infinity;
    altRoutes.forEach((rt, idx) => {
      if (idx === selectedAltIdx || rt.length < 2) return;
      try {
        const snap = t.nearestPointOnLine(t.lineString(rt), clickPt, { units: 'kilometers' });
        const d = Number(snap?.properties?.dist ?? Infinity);
        if (d <= 0.12 && d < bestAltDist) {
          bestAltDist = d;
          bestAltIdx = idx;
        }
      } catch {}
    });
    if (bestAltIdx >= 0) {
      routeHistory.push(activeCoords.map((c) => [c[0], c[1]]));
      activeCoords = dedupeCoords(altRoutes[bestAltIdx]);
      selectedAltIdx = bestAltIdx;
      isCustom = bestAltIdx > 0;
      updateRouteDisplay();
      notify(`✓ Route ${bestAltIdx + 1} select ho gaya`);
      return;
    }

    // B) Local-Only OSRM Detour Splice around clicked point (halfWindowKm clamped 1.2 - 2.5 km)
    if (activeCoords.length < 2) return;
    busyOsrm = true;
    try {
      const line = t.lineString(activeCoords);
      const totalKm = Math.max(0.05, t.length(line, { units: 'kilometers' }));
      const snapped = t.nearestPointOnLine(line, clickPt, { units: 'kilometers' });
      const locKm = Number(snapped?.properties?.location ?? 0);
      const halfWindowKm = Math.max(1.2, Math.min(2.5, totalKm * 0.22));
      const entryKm = Math.max(0, locKm - halfWindowKm);
      const exitKm = Math.min(totalKm, locKm + halfWindowKm);
      const entryCoord = entryKm <= 0.005
        ? startCoord
        : t.along(line, entryKm, { units: 'kilometers' }).geometry.coordinates;
      const exitCoord = exitKm >= totalKm - 0.005
        ? endCoord
        : t.along(line, exitKm, { units: 'kilometers' }).geometry.coordinates;

      const detours = await fetchOsrmRoutes([entryCoord, clickCoord, exitCoord], false);
      if (!detours.length) {
        notify('⚠️ Is gali ka data map me nahi hai — Draw Bypass se jodein');
        return;
      }
      const detourCoords = detours[0];
      const detourLine = t.lineString(detourCoords);
      const snapCheck = t.nearestPointOnLine(detourLine, clickPt, { units: 'kilometers' });
      const tapDistKm = Number(snapCheck?.properties?.dist ?? Infinity);
      const detourKm = t.length(detourLine, { units: 'kilometers' });
      const origWindowKm = Math.max(0.25, exitKm - entryKm);

      if (tapDistKm > 0.14 || detourKm > origWindowKm * 2.4) {
        notify('⚠️ Is gali ka data map me nahi hai — Draw Bypass se jodein');
        return;
      }

      const prefix = entryKm > 0.01
        ? t.lineSliceAlong(line, 0, entryKm, { units: 'kilometers' }).geometry.coordinates
        : [startCoord];
      const suffix = exitKm < totalKm - 0.01
        ? t.lineSliceAlong(line, exitKm, totalKm, { units: 'kilometers' }).geometry.coordinates
        : [endCoord];

      const merged = dedupeCoords([...prefix, ...detourCoords, ...suffix]);
      merged[0] = [startCoord[0], startCoord[1]];
      merged[merged.length - 1] = [endCoord[0], endCoord[1]];

      routeHistory.push(activeCoords.map((c) => [c[0], c[1]]));
      activeCoords = merged;
      selectedAltIdx = -1;
      isCustom = true;
      updateRouteDisplay();
      notify('✓ Local सड़क जुड़ गई!');
    } catch {
      notify('⚠️ Is gali ka data map me nahi hai — Draw Bypass se jodein');
    } finally {
      busyOsrm = false;
    }
  };

  // Mode 3: Draw Bypass (Pure Client Smooth Hand-Draw — Zero OSRM Interference)
  const finishDrawStroke = (rawStroke) => {
    updateLiveDrawLine([]);
    if (!Array.isArray(rawStroke) || rawStroke.length < 2) return;
    const t = getTurf();
    if (!t || activeCoords.length < 2) return;

    try {
      const activeLine = t.lineString(activeCoords);
      const totalKm = Math.max(0.05, t.length(activeLine, { units: 'kilometers' }));

      // 1. Accidental Overshoot Trim on BOTH ends
      let stroke = trimStrokeOvershoot(dedupeCoords(rawStroke), activeLine, startCoord, endCoord);
      if (stroke.length < 2) return;

      // 2. Project entry & exit onto existing route (or Start/End pins) & handle Reverse-Draw safely
      const projectEnd = (coord) => {
        const dStart = haversineKmLocal(coord[1], coord[0], startCoord[1], startCoord[0]);
        const dEnd = haversineKmLocal(coord[1], coord[0], endCoord[1], endCoord[0]);
        if (dStart <= 0.028) return { locKm: 0, anchor: [startCoord[0], startCoord[1]] };
        if (dEnd <= 0.028) return { locKm: totalKm, anchor: [endCoord[0], endCoord[1]] };
        const snap = t.nearestPointOnLine(activeLine, t.point(coord), { units: 'kilometers' });
        return {
          locKm: Number(snap?.properties?.location ?? 0),
          anchor: snap?.geometry?.coordinates || coord
        };
      };

      let p0 = projectEnd(stroke[0]);
      let p1 = projectEnd(stroke[stroke.length - 1]);

      if (p0.locKm > p1.locKm) {
        stroke = stroke.slice().reverse();
        const tmp = p0;
        p0 = p1;
        p1 = tmp;
      }

      // 3. Pure Client Smoothing: turf.simplify (0.00009, highQuality) + turf.bezierSpline (6000, 0.3)
      const anchored = dedupeCoords([p0.anchor, ...stroke, p1.anchor]);
      let smoothedCoords = anchored;
      if (anchored.length >= 3) {
        try {
          const simp = t.simplify(t.lineString(anchored), { tolerance: 0.00009, highQuality: true });
          const simpCoords = simp?.geometry?.coordinates || anchored;
          if (simpCoords.length >= 3) {
            const spl = t.bezierSpline(t.lineString(simpCoords), { resolution: 6000, sharpness: 0.3 });
            smoothedCoords = spl?.geometry?.coordinates || simpCoords;
          } else {
            smoothedCoords = simpCoords;
          }
        } catch {
          smoothedCoords = anchored;
        }
      }
      smoothedCoords = dedupeCoords(smoothedCoords);
      smoothedCoords[0] = [p0.anchor[0], p0.anchor[1]];
      smoothedCoords[smoothedCoords.length - 1] = [p1.anchor[0], p1.anchor[1]];

      // 4. Splice cleanly into active route
      const prefix = p0.locKm > 0.005
        ? t.lineSliceAlong(activeLine, 0, p0.locKm, { units: 'kilometers' }).geometry.coordinates
        : [[startCoord[0], startCoord[1]]];
      const suffix = p1.locKm < totalKm - 0.005
        ? t.lineSliceAlong(activeLine, p1.locKm, totalKm, { units: 'kilometers' }).geometry.coordinates
        : [[endCoord[0], endCoord[1]]];

      const merged = dedupeCoords([...prefix, ...smoothedCoords, ...suffix]);
      merged[0] = [startCoord[0], startCoord[1]];
      merged[merged.length - 1] = [endCoord[0], endCoord[1]];

      routeHistory.push(activeCoords.map((c) => [c[0], c[1]]));
      activeCoords = merged;
      selectedAltIdx = -1;
      isCustom = true;
      updateRouteDisplay();
      notify('✓ Bypass रास्ता smoothly जुड़ गया!');
    } catch {
      notify('⚠️ Stroke jodne me dikkat aayi — dobara draw karein');
    }
  };

  // Mouse + Single-Finger Touch handlers for Draw Bypass
  const canvasEl = editorMap.getCanvas();
  const clientToLngLat = (clientX, clientY) => {
    const rect = canvasEl.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    const ll = editorMap.unproject([x, y]);
    return { x, y, coord: [ll.lng, ll.lat] };
  };

  const onMouseDown = (e) => {
    if (editorMode !== 'draw' || ctrlHeld || e.ctrlKey || e.button !== 0) return;
    e.preventDefault();
    isDrawing = true;
    const p = clientToLngLat(e.clientX, e.clientY);
    drawPoints = [p.coord];
    lastDrawPx = { x: p.x, y: p.y };
    updateLiveDrawLine(drawPoints);
  };
  const onMouseMove = (e) => {
    if (!isDrawing || editorMode !== 'draw') return;
    const p = clientToLngLat(e.clientX, e.clientY);
    if (!lastDrawPx || Math.hypot(p.x - lastDrawPx.x, p.y - lastDrawPx.y) >= 3) {
      drawPoints.push(p.coord);
      lastDrawPx = { x: p.x, y: p.y };
      updateLiveDrawLine(drawPoints);
    }
  };
  const onMouseUp = () => {
    if (!isDrawing) return;
    isDrawing = false;
    const stroke = drawPoints.slice();
    drawPoints = [];
    lastDrawPx = null;
    finishDrawStroke(stroke);
  };

  const onTouchStart = (e) => {
    if (editorMode !== 'draw' || e.touches.length !== 1) {
      if (isDrawing) {
        isDrawing = false;
        drawPoints = [];
        updateLiveDrawLine([]);
      }
      return;
    }
    e.preventDefault();
    const touch = e.touches[0];
    isDrawing = true;
    const p = clientToLngLat(touch.clientX, touch.clientY);
    drawPoints = [p.coord];
    lastDrawPx = { x: p.x, y: p.y };
    updateLiveDrawLine(drawPoints);
  };
  const onTouchMove = (e) => {
    if (!isDrawing || editorMode !== 'draw' || e.touches.length !== 1) return;
    e.preventDefault();
    const touch = e.touches[0];
    const p = clientToLngLat(touch.clientX, touch.clientY);
    if (!lastDrawPx || Math.hypot(p.x - lastDrawPx.x, p.y - lastDrawPx.y) >= 3) {
      drawPoints.push(p.coord);
      lastDrawPx = { x: p.x, y: p.y };
      updateLiveDrawLine(drawPoints);
    }
  };
  const onTouchEnd = () => {
    if (!isDrawing) return;
    isDrawing = false;
    const stroke = drawPoints.slice();
    drawPoints = [];
    lastDrawPx = null;
    finishDrawStroke(stroke);
  };

  const onKeyDown = (e) => {
    if (e.key === 'Escape') {
      closeModal();
      return;
    }
    if (e.key === 'Control' && !ctrlHeld) {
      ctrlHeld = true;
      if (editorMode === 'draw') {
        editorMap.dragPan.enable();
        if (canvasEl) canvasEl.style.cursor = 'grab';
      }
    }
  };
  const onKeyUp = (e) => {
    if (e.key === 'Control' && ctrlHeld) {
      ctrlHeld = false;
      if (editorMode === 'draw') {
        editorMap.dragPan.disable();
        if (canvasEl) canvasEl.style.cursor = 'crosshair';
      }
    }
  };

  const onMapClick = (e) => {
    if (editorMode === 'tap') {
      handleTapRoad(e.lngLat);
    }
  };

  const onModeMoveClick = () => applyEditorMode('move');
  const onModeTapClick = () => applyEditorMode('tap');
  const onModeDrawClick = () => applyEditorMode('draw');

  const onUndoClick = () => {
    if (!routeHistory.length) return;
    activeCoords = routeHistory.pop();
    selectedAltIdx = -1;
    updateRouteDisplay();
    notify('↶ Pichhla step restore ho gaya');
  };

  const onResetClick = async () => {
    if ((routeHistory.length > 0 || isCustom) && !window.confirm('कस्टम रास्ता हटाकर डिफ़ॉल्ट ऑटो रूट रिस्टोर करें?')) {
      return;
    }
    try {
      const fresh = altRoutes.length ? altRoutes : await fetchOsrmRoutes([startCoord, endCoord], true);
      if (fresh.length) {
        altRoutes = fresh;
        activeCoords = dedupeCoords(fresh[0]);
        selectedAltIdx = 0;
      } else {
        activeCoords = [startCoord, endCoord];
        selectedAltIdx = -1;
      }
      routeHistory = [];
      isCustom = false;
      updateRouteDisplay();
      fitMapToCoords(activeCoords);
      notify('✓ Auto OSRM route restore ho gaya');
    } catch {
      notify('⚠️ Auto route fetch nahi ho saka');
    }
  };

  const closeModal = () => {
    if (activeCleanup) {
      const fn = activeCleanup;
      activeCleanup = null;
      fn();
    }
  };

  const onCancelClick = () => closeModal();
  const onSaveClick = () => {
    const rounded = dedupeCoords(activeCoords).map((c) => [Number(c[0].toFixed(5)), Number(c[1].toFixed(5))]);
    const finalIsCustom = Boolean(isCustom);
    closeModal();
    if (typeof onSave === 'function') {
      onSave(rounded, finalIsCustom);
    }
  };

  btnMove?.addEventListener('click', onModeMoveClick);
  btnTap?.addEventListener('click', onModeTapClick);
  btnDraw?.addEventListener('click', onModeDrawClick);
  btnUndo?.addEventListener('click', onUndoClick);
  btnReset?.addEventListener('click', onResetClick);
  btnCancel?.addEventListener('click', onCancelClick);
  btnSave?.addEventListener('click', onSaveClick);
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  canvasEl.addEventListener('mousedown', onMouseDown);
  window.addEventListener('mousemove', onMouseMove);
  window.addEventListener('mouseup', onMouseUp);
  canvasEl.addEventListener('touchstart', onTouchStart, { passive: false });
  canvasEl.addEventListener('touchmove', onTouchMove, { passive: false });
  canvasEl.addEventListener('touchend', onTouchEnd);
  editorMap.on('click', onMapClick);

  activeCleanup = () => {
    btnMove?.removeEventListener('click', onModeMoveClick);
    btnTap?.removeEventListener('click', onModeTapClick);
    btnDraw?.removeEventListener('click', onModeDrawClick);
    btnUndo?.removeEventListener('click', onUndoClick);
    btnReset?.removeEventListener('click', onResetClick);
    btnCancel?.removeEventListener('click', onCancelClick);
    btnSave?.removeEventListener('click', onSaveClick);
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    canvasEl.removeEventListener('mousedown', onMouseDown);
    window.removeEventListener('mousemove', onMouseMove);
    window.removeEventListener('mouseup', onMouseUp);
    canvasEl.removeEventListener('touchstart', onTouchStart);
    canvasEl.removeEventListener('touchmove', onTouchMove);
    canvasEl.removeEventListener('touchend', onTouchEnd);
    try { editorMap.off('click', onMapClick); } catch {}
    try { editorMap.remove(); } catch {}
    modal.classList.add('hidden');
  };

  editorMap.on('load', async () => {
    editorMap.addSource('pe-alts', {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] }
    });
    editorMap.addLayer({
      id: 'pe-alts-line',
      type: 'line',
      source: 'pe-alts',
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: { 'line-color': '#94a3b8', 'line-width': 4, 'line-dasharray': [2, 2], 'line-opacity': 0.8 }
    });

    editorMap.addSource('pe-active', {
      type: 'geojson',
      data: { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: activeCoords } }
    });
    editorMap.addLayer({
      id: 'pe-active-casing',
      type: 'line',
      source: 'pe-active',
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: { 'line-color': '#020617', 'line-width': 8.5, 'line-opacity': 0.9 }
    });
    editorMap.addLayer({
      id: 'pe-active-line',
      type: 'line',
      source: 'pe-active',
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: { 'line-color': '#00e5ff', 'line-width': 4.5, 'line-opacity': 1 }
    });

    editorMap.addSource('pe-draw', {
      type: 'geojson',
      data: { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [] } }
    });
    editorMap.addLayer({
      id: 'pe-draw-line',
      type: 'line',
      source: 'pe-draw',
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: { 'line-color': '#f59e0b', 'line-width': 4, 'line-dasharray': [1.5, 1.5], 'line-opacity': 0.95 }
    });

    applyEditorMode('move');
    updateRouteDisplay();
    fitMapToCoords(activeCoords);

    // Load OSRM alternatives in background
    try {
      const fetched = await fetchOsrmRoutes([startCoord, endCoord], true);
      if (fetched.length) {
        altRoutes = fetched;
        if (!Array.isArray(initialCoords) || initialCoords.length < 2) {
          activeCoords = dedupeCoords(fetched[0]);
          selectedAltIdx = 0;
          isCustom = false;
          fitMapToCoords(activeCoords);
        }
        updateRouteDisplay();
      }
    } catch {}
  });
}
