import { HOOK_GRADIENTS } from './config.js';

export function easeOutBack(x) {
  const c1 = 1.70158, c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
}

export function easeInOutCubic(t) {
  const x = Math.max(0, Math.min(1, t));
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

export function parseTimeToMinutes(label) {
  const s = String(label || '').toLowerCase();
  const hMatch = s.match(/(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|hour|hours|घं)/);
  const mMatch = s.match(/(\d+(?:\.\d+)?)\s*(?:m|min|mins|minute|मि)/);
  let mins = 0;
  if (hMatch) mins += parseFloat(hMatch[1]) * 60;
  if (mMatch) mins += parseFloat(mMatch[1]);
  if (!hMatch && !mMatch) {
    const n = parseFloat(s);
    if (Number.isFinite(n)) mins = n;
  }
  return Math.max(1, Math.round(mins || 60));
}

export function formatMinutesLive(mins) {
  const m = Math.max(0, Math.round(mins));
  const h = Math.floor(m / 60);
  const rem = m % 60;
  if (h <= 0) return `${rem}m`;
  return rem === 0 ? `${h}h` : `${h}h ${rem}m`;
}

export function drawRadarPin(ctx, x, y, baseRadius, label, color, mediaEl, scale = 1, sec = 0, bigText = '') {
  if (scale <= 0.02 || !Number.isFinite(x) || !Number.isFinite(y)) return;
  const r = baseRadius * scale;
  ctx.save();
  ctx.translate(x, y);

  for (let i = 0; i < 3; i++) {
    const phase = ((sec * 0.85) + i / 3) % 1;
    const waveR = r + phase * (r * 1.45 + 16);
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(1.2, 3.2 * (1 - phase));
    ctx.globalAlpha = (1 - phase) * 0.65;
    ctx.beginPath();
    ctx.arc(0, 0, waveR, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  ctx.shadowColor = 'rgba(0,0,0,0.78)';
  ctx.shadowBlur = 16;
  ctx.fillStyle = '#0b1220';
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowBlur = 0;

  if (mediaEl) {
    const iw = mediaEl.videoWidth || mediaEl.naturalWidth || mediaEl.width || 0;
    const ih = mediaEl.videoHeight || mediaEl.naturalHeight || mediaEl.height || 0;
    if (iw > 0 && ih > 0) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(0, 0, Math.max(2, r - 3), 0, Math.PI * 2);
      ctx.clip();
      const sc = Math.max((r * 2) / iw, (r * 2) / ih);
      ctx.drawImage(mediaEl, -(iw * sc) / 2, -(ih * sc) / 2, iw * sc, ih * sc);
      ctx.restore();
    }
  } else if (bigText) {
    ctx.fillStyle = color;
    ctx.font = `900 ${Math.round(r * 0.6)}px "Inter", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(bigText.slice(0, 5), 0, 1);
  } else {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.34, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.strokeStyle = color;
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.stroke();

  if (label) {
    ctx.font = '800 15px "Noto Sans Devanagari", "Inter", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const tw = ctx.measureText(label).width;
    const bw = tw + 20, bh = 26, ly = r + 17;
    ctx.fillStyle = 'rgba(7, 11, 20, 0.92)';
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.roundRect(-bw / 2, ly - bh / 2, bw, bh, 8);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.fillText(label, 0, ly + 1);
  }
  ctx.restore();
}

export function drawNeonLaser(ctx, map, coords, progress = 1, glowColor = '#00f0ff', w = 420, h = 750) {
  if (!coords || coords.length < 2 || progress <= 0.002) return;
  const endIdx = Math.max(1, Math.floor((coords.length - 1) * Math.min(1, progress)));
  const stride = Math.max(1, Math.floor(endIdx / 260));
  const segs = [];
  let cur = [];
  let lastPt = null;
  const marginX = w * 0.9, marginY = h * 0.9;
  const maxJump = Math.max(w, h) * 0.75;

  for (let i = 0; i <= endIdx; i += stride) {
    const p = map.project(coords[i]);
    const valid = Number.isFinite(p.x) && Number.isFinite(p.y) &&
      p.x >= -marginX && p.x <= w + marginX && p.y >= -marginY && p.y <= h + marginY;
    if (!valid || (lastPt && Math.hypot(p.x - lastPt.x, p.y - lastPt.y) > maxJump)) {
      if (cur.length >= 2) segs.push(cur);
      cur = valid ? [p] : [];
    } else {
      cur.push(p);
    }
    lastPt = valid ? p : null;
  }
  const tipExact = map.project(coords[endIdx]);
  if (Number.isFinite(tipExact.x) && Number.isFinite(tipExact.y) &&
      tipExact.x >= -marginX && tipExact.x <= w + marginX && tipExact.y >= -marginY && tipExact.y <= h + marginY) {
    if (!lastPt || Math.hypot(tipExact.x - lastPt.x, tipExact.y - lastPt.y) <= maxJump) cur.push(tipExact);
  }
  if (cur.length >= 2) segs.push(cur);
  if (!segs.length) return;

  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  const strokeSegs = () => {
    ctx.beginPath();
    for (const seg of segs) {
      seg.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    }
    ctx.stroke();
  };
  ctx.strokeStyle = glowColor; ctx.lineWidth = 11; ctx.globalAlpha = 0.30; strokeSegs();
  ctx.globalAlpha = 0.95; ctx.lineWidth = 4.8; strokeSegs();
  ctx.lineWidth = 2; ctx.strokeStyle = '#ffffff'; strokeSegs();

  if (Number.isFinite(tipExact.x) && Number.isFinite(tipExact.y) &&
      tipExact.x >= -20 && tipExact.x <= w + 20 && tipExact.y >= -20 && tipExact.y <= h + 20) {
    ctx.fillStyle = '#ffffff';
    ctx.shadowColor = glowColor;
    ctx.shadowBlur = 18;
    ctx.beginPath();
    ctx.arc(tipExact.x, tipExact.y, 5.5, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

// FRUSTUM-SAFE Realistic Railway Track (ZERO diagonal ghost lines on 3D tilted camera!)
export function drawRealisticRailwayTrack(ctx, map, coords, w, h, curIdx = 0) {
  if (!coords || coords.length < 2) return;
  const startI = Math.max(0, curIdx - 80);
  const endI = Math.min(coords.length - 1, curIdx + 240);
  const span = endI - startI;
  if (span < 1) return;

  const stride = Math.max(1, Math.floor(span / 180));
  const marginX = w * 0.55, marginY = h * 0.55;
  const maxJump = w * 0.65;

  const segments = [];
  let curSeg = [];
  let prevP = null;

  for (let i = startI; i <= endI; i += stride) {
    const p = map.project(coords[i]);
    const inBounds = Number.isFinite(p.x) && Number.isFinite(p.y) &&
      p.x >= -marginX && p.x <= w + marginX &&
      p.y >= -marginY && p.y <= h + marginY;

    if (!inBounds) {
      if (curSeg.length >= 2) segments.push(curSeg);
      curSeg = [];
      prevP = null;
      continue;
    }
    if (prevP && Math.hypot(p.x - prevP.x, p.y - prevP.y) > maxJump) {
      if (curSeg.length >= 2) segments.push(curSeg);
      curSeg = [p];
    } else {
      curSeg.push(p);
    }
    prevP = p;
  }
  if (curSeg.length >= 2) segments.push(curSeg);
  if (!segments.length) return;

  ctx.save();
  ctx.lineCap = 'butt';
  ctx.lineJoin = 'round';

  // 1. Crushed stone ballast
  ctx.strokeStyle = 'rgba(51, 65, 85, 0.84)';
  ctx.lineWidth = 14;
  ctx.beginPath();
  for (const pts of segments) {
    pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
  }
  ctx.stroke();

  // 2. Wooden cross-sleepers
  ctx.strokeStyle = '#78350f';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  for (const pts of segments) {
    let carry = 0;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      if ((a.x < -25 && b.x < -25) || (a.x > w + 25 && b.x > w + 25) || (a.y < -25 && b.y < -25) || (a.y > h + 25 && b.y > h + 25)) continue;
      const segLen = Math.hypot(b.x - a.x, b.y - a.y);
      if (segLen < 0.5 || segLen > maxJump) continue;
      const nx = -(b.y - a.y) / segLen, ny = (b.x - a.x) / segLen;
      for (let d = carry; d < segLen; d += 7) {
        const t = d / segLen;
        const sx = a.x + (b.x - a.x) * t, sy = a.y + (b.y - a.y) * t;
        ctx.moveTo(sx - nx * 6.5, sy - ny * 6.5);
        ctx.lineTo(sx + nx * 6.5, sy + ny * 6.5);
      }
      carry = (7 - ((segLen - carry) % 7)) % 7;
    }
  }
  ctx.stroke();

  // 3. Twin metallic steel rails (per continuous segment only)
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1.8;
  for (const side of [-3.4, 3.4]) {
    ctx.beginPath();
    for (const pts of segments) {
      let started = false;
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i];
        const prev = pts[Math.max(0, i - 1)], next = pts[Math.min(pts.length - 1, i + 1)];
        const dx = next.x - prev.x, dy = next.y - prev.y;
        const len = Math.hypot(dx, dy) || 1;
        const rx = p.x - (dy / len) * side, ry = p.y + (dx / len) * side;
        if (!started) { ctx.moveTo(rx, ry); started = true; } else ctx.lineTo(rx, ry);
      }
    }
    ctx.stroke();
  }
  ctx.restore();
}

export function drawSleekSUV(ctx, x, y, angRad, scale = 1, tiltDeg = 50) {
  const tiltRatio = Math.max(0, Math.min(1, tiltDeg / 70));
  const squashY = 1 - tiltRatio * 0.2;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angRad);
  ctx.scale(scale, scale * squashY);

  ctx.fillStyle = 'rgba(0,0,0,0.48)';
  ctx.beginPath(); ctx.roundRect(-12, -21 + tiltRatio * 4, 24, 46, 7); ctx.fill();
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(-12.5, 9, 3, 8); ctx.fillRect(9.5, 9, 3, 8);
  ctx.fillRect(-12.5, -17, 3, 8); ctx.fillRect(9.5, -17, 3, 8);
  ctx.fillStyle = '#ffffff'; ctx.strokeStyle = '#334155'; ctx.lineWidth = 1.4;
  ctx.beginPath(); ctx.roundRect(-10.5, -22, 21, 44, 6); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#0f172a'; ctx.beginPath(); ctx.roundRect(-7.5, -10, 15, 22, 3); ctx.fill();
  ctx.fillStyle = '#f1f5f9'; ctx.beginPath(); ctx.roundRect(-6.5, -3, 13, 11, 2); ctx.fill();
  ctx.fillStyle = '#fef08a'; ctx.fillRect(-8, -21.5, 4.5, 2.2); ctx.fillRect(3.5, -21.5, 4.5, 2.2);
  ctx.fillStyle = '#ef4444'; ctx.fillRect(-8, 19.5, 4.5, 2); ctx.fillRect(3.5, 19.5, 4.5, 2);
  ctx.restore();
}

export function drawTrainCoach(ctx, x, y, angRad, scale = 1, isEngine = false) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angRad);
  ctx.scale(scale, scale);

  ctx.fillStyle = 'rgba(0,0,0,0.48)';
  ctx.beginPath(); ctx.roundRect(-10, -19, 20, 40, 5); ctx.fill();

  ctx.fillStyle = isEngine ? '#1d4ed8' : '#2563eb';
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.roundRect(-9, -20, 18, 40, isEngine ? 7 : 4); ctx.fill(); ctx.stroke();

  ctx.fillStyle = isEngine ? '#f97316' : '#fb923c';
  ctx.beginPath(); ctx.roundRect(-6, -15, 12, 30, 3); ctx.fill();

  if (isEngine) {
    ctx.fillStyle = '#0f172a';
    ctx.beginPath(); ctx.roundRect(-6.5, -18, 13, 7, 3); ctx.fill();
    ctx.fillStyle = '#fef08a';
    ctx.fillRect(-6, -19.8, 4, 2); ctx.fillRect(2, -19.8, 4, 2);
  }
  ctx.restore();
}

export function drawAirplane(ctx, x, y, angRad, scale = 1, altFrac = 0.5) {
  const climb = 0.9 + altFrac * 0.45;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angRad);
  ctx.scale(scale * climb, scale * climb);

  ctx.save();
  ctx.translate(10 + altFrac * 18, 12 + altFrac * 20);
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  ctx.beginPath();
  ctx.moveTo(0, -20); ctx.lineTo(4, -4); ctx.lineTo(22, 6); ctx.lineTo(22, 10);
  ctx.lineTo(4, 5); ctx.lineTo(3, 15); ctx.lineTo(9, 19); ctx.lineTo(-9, 19);
  ctx.lineTo(-3, 15); ctx.lineTo(-4, 5); ctx.lineTo(-22, 10); ctx.lineTo(-22, 6);
  ctx.lineTo(-4, -4); ctx.closePath(); ctx.fill();
  ctx.restore();

  ctx.fillStyle = '#f8fafc';
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(0, -22); ctx.lineTo(4, -5); ctx.lineTo(24, 5); ctx.lineTo(24, 9);
  ctx.lineTo(4, 4); ctx.lineTo(3, 15); ctx.lineTo(10, 19); ctx.lineTo(10, 21);
  ctx.lineTo(0, 19); ctx.lineTo(-10, 21); ctx.lineTo(-10, 19); ctx.lineTo(-3, 15);
  ctx.lineTo(-4, 4); ctx.lineTo(-24, 9); ctx.lineTo(-24, 5); ctx.lineTo(-4, -5);
  ctx.closePath(); ctx.fill(); ctx.stroke();

  ctx.fillStyle = '#0284c7';
  ctx.beginPath(); ctx.roundRect(-2.5, -16, 5, 6, 2); ctx.fill();
  ctx.restore();
}

export function drawHookTitle(ctx, w, title, gradKey = 'royal_gold', fontSize = 23, alpha = 1) {
  if (!title || alpha <= 0.01) return;
  const stops = HOOK_GRADIENTS[gradKey] || HOOK_GRADIENTS.royal_gold;
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
  ctx.font = `900 ${fontSize}px "Noto Sans Devanagari", "Inter", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  const maxW = w - 36;
  const words = title.split(/\s+/);
  const lines = [];
  let line = '';
  for (const wd of words) {
    const test = line ? `${line} ${wd}` : wd;
    if (ctx.measureText(test).width > maxW && line) { lines.push(line); line = wd; }
    else line = test;
  }
  if (line) lines.push(line);
  const lineH = fontSize * 1.28, y0 = 22;
  const boxW = Math.min(w - 22, Math.max(...lines.map((l) => ctx.measureText(l).width)) + 30);
  const boxH = lines.length * lineH + 18;
  ctx.fillStyle = 'rgba(5, 9, 18, 0.80)';
  ctx.strokeStyle = stops[1];
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.roundRect(w / 2 - boxW / 2, y0 - 8, boxW, boxH, 14); ctx.fill(); ctx.stroke();
  const grad = ctx.createLinearGradient(w / 2 - boxW / 2, y0, w / 2 + boxW / 2, y0 + boxH);
  grad.addColorStop(0, stops[0]); grad.addColorStop(0.5, stops[1]); grad.addColorStop(1, stops[2]);
  ctx.fillStyle = grad;
  lines.forEach((l, i) => ctx.fillText(l, w / 2, y0 + i * lineH));
  ctx.restore();
}

export function drawHighwayStopBoard(ctx, x, y, name, color = 'green', passed = false) {
  if (!name) return;
  ctx.save();
  ctx.font = '800 13.5px "Noto Sans Devanagari", "Inter", sans-serif';
  const tw = ctx.measureText(name).width;
  const bw = Math.max(72, tw + 22), bh = 28, bx = x - bw / 2, by = y - bh - 16;
  ctx.strokeStyle = '#cbd5e1'; ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(x - bw * 0.28, y); ctx.lineTo(x - bw * 0.28, by + bh);
  ctx.moveTo(x + bw * 0.28, y); ctx.lineTo(x + bw * 0.28, by + bh);
  ctx.stroke();
  const isYellow = color === 'yellow';
  ctx.shadowColor = 'rgba(0,0,0,0.65)'; ctx.shadowBlur = 10;
  ctx.fillStyle = isYellow ? '#facc15' : '#15803d';
  ctx.strokeStyle = passed ? '#38bdf8' : '#ffffff'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.roundRect(bx, by, bw, bh, 7); ctx.fill(); ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.fillStyle = isYellow ? '#090d16' : '#ffffff';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(name, x, by + bh / 2 + 1);
  ctx.restore();
}

export function drawPromoBillboard(ctx, x, y, text, accent = '#facc15') {
  if (!text) return;
  ctx.save();
  ctx.font = '800 13.5px "Noto Sans Devanagari", "Inter", sans-serif';
  const tw = ctx.measureText(text).width;
  const bw = Math.max(94, tw + 26), bh = 34, bx = x - bw / 2, by = y - bh - 16;
  ctx.strokeStyle = '#e2e8f0'; ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(x - bw * 0.26, y); ctx.lineTo(x - bw * 0.26, by + bh);
  ctx.moveTo(x + bw * 0.26, y); ctx.lineTo(x + bw * 0.26, by + bh);
  ctx.stroke();
  ctx.shadowColor = accent; ctx.shadowBlur = 14;
  const bg = ctx.createLinearGradient(bx, by, bx + bw, by + bh);
  bg.addColorStop(0, '#1e1b4b'); bg.addColorStop(1, '#3b0764');
  ctx.fillStyle = bg; ctx.strokeStyle = accent; ctx.lineWidth = 2.2;
  ctx.beginPath(); ctx.roundRect(bx, by, bw, bh, 8); ctx.fill(); ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.fillStyle = accent;
  ctx.beginPath(); ctx.roundRect(x - 28, by - 9, 56, 15, 999); ctx.fill();
  ctx.font = '800 8px "Inter", sans-serif'; ctx.fillStyle = '#090d16';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('📢 PROMO', x, by - 1);
  ctx.font = '800 13.5px "Noto Sans Devanagari", "Inter", sans-serif'; ctx.fillStyle = '#fef08a';
  ctx.fillText(text, x, by + bh / 2 + 2);
  ctx.restore();
}

export function drawDraggableCircleLogo(ctx, w, h, brand, logoImg) {
  const mode = brand.mode || 'logo_text';
  const showLogo = (mode === 'logo_only' || mode === 'logo_text') && logoImg && logoImg.complete && logoImg.naturalWidth > 0;
  const showText = (mode === 'text_only' || mode === 'logo_text') && (brand.display_name || '').trim();
  if (!showLogo && !showText) return null;

  const size = Number(brand.size) || 44;
  const alpha = Math.max(0.1, Math.min(1, Number(brand.opacity ?? 0.92)));
  const cx = Math.round(w * ((brand.xPct ?? 24) / 100));
  const cy = Math.round(h * ((brand.yPct ?? 88) / 100));
  const accent = brand.accent || '#f59e0b';

  ctx.save();
  ctx.globalAlpha = alpha;
  let hitRect = { x: cx - size / 2, y: cy - size / 2, w: size, h: size };

  if (showLogo && !showText) {
    const r = size / 2;
    ctx.shadowColor = 'rgba(0,0,0,0.6)'; ctx.shadowBlur = 10;
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fillStyle = '#0f172a'; ctx.fill();
    ctx.shadowBlur = 0;
    ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, r - 2, 0, Math.PI * 2); ctx.clip();
    const sc = Math.max(size / logoImg.naturalWidth, size / logoImg.naturalHeight);
    ctx.drawImage(logoImg, cx - (logoImg.naturalWidth * sc) / 2, cy - (logoImg.naturalHeight * sc) / 2, logoImg.naturalWidth * sc, logoImg.naturalHeight * sc);
    ctx.restore();
    ctx.strokeStyle = accent; ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
  } else {
    const name = (brand.display_name || '').trim();
    const fontSize = Math.max(11, Math.round(size * 0.34));
    ctx.font = `800 ${fontSize}px "Inter", "Noto Sans Devanagari", sans-serif`;
    const tw = showText ? ctx.measureText(name).width : 0;
    const ph = Math.max(30, size);
    const pw = (showLogo ? size + 8 : 12) + tw + 14;
    const x0 = cx - pw / 2, y0 = cy - ph / 2;
    hitRect = { x: x0, y: y0, w: pw, h: ph };
    ctx.fillStyle = 'rgba(7, 11, 20, 0.82)'; ctx.strokeStyle = accent; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.roundRect(x0, y0, pw, ph, 999); ctx.fill(); ctx.stroke();
    if (showLogo) {
      const lr = (ph - 8) / 2, lcx = x0 + 4 + lr;
      ctx.save(); ctx.beginPath(); ctx.arc(lcx, cy, lr, 0, Math.PI * 2); ctx.clip();
      const sc = Math.max((lr * 2) / logoImg.naturalWidth, (lr * 2) / logoImg.naturalHeight);
      ctx.drawImage(logoImg, lcx - (logoImg.naturalWidth * sc) / 2, cy - (logoImg.naturalHeight * sc) / 2, logoImg.naturalWidth * sc, logoImg.naturalHeight * sc);
      ctx.restore();
    }
    if (showText) {
      ctx.fillStyle = '#ffffff'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillText(name, x0 + (showLogo ? ph + 2 : 14), cy + 1);
    }
  }
  ctx.restore();
  return hitRect;
}

// LIVE RUNNING HUD: KM + LIVE RUNNING TIME + LIVE COST + RIGHT-FACING VEHICLE ICON!
export function drawLiveHud(ctx, w, kmDone, totalKm, timeLabel, totalCost, frac, routeMode = 'road', accent = '#f59e0b') {
  const f = Math.max(0, Math.min(1, frac));
  const disp = Math.round(kmDone), dispTotal = Math.round(totalKm);
  const totalMins = parseTimeToMinutes(timeLabel);
  const liveTimeStr = formatMinutesLive(totalMins * f);
  const costNow = Math.round((Number(totalCost) || 0) * f);
  const vehIcon = routeMode === 'train' ? '🚆' : routeMode === 'flight' ? '✈️' : '🚗';
  const flipRight = routeMode !== 'flight'; // 🚗 & 🚆 face left by default -> flip to face RIGHT!

  ctx.save();
  const bw = w - 24, x = 12, y = 12, bh = 54;
  ctx.fillStyle = 'rgba(7, 11, 20, 0.88)';
  ctx.strokeStyle = accent;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.roundRect(x, y, bw, bh, 12);
  ctx.fill();
  ctx.stroke();

  ctx.font = '800 13px "Inter", "Noto Sans Devanagari", sans-serif';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffffff'; ctx.textAlign = 'left';
  ctx.fillText(`📍 ${disp}/${dispTotal} km`, x + 12, y + 18);
  ctx.fillStyle = '#7dd3fc'; ctx.textAlign = 'center';
  ctx.fillText(`⏱ ${liveTimeStr}`, w / 2, y + 18);
  ctx.fillStyle = '#fde047'; ctx.textAlign = 'right';
  ctx.fillText(`💰 ₹${costNow.toLocaleString()}`, x + bw - 12, y + 18);

  const tx = x + 16, tw = bw - 32, ty = y + bh - 12;
  ctx.fillStyle = 'rgba(255,255,255,0.16)';
  ctx.beginPath(); ctx.roundRect(tx, ty - 2, tw, 4, 2); ctx.fill();
  ctx.fillStyle = accent;
  ctx.beginPath(); ctx.roundRect(tx, ty - 2, tw * f, 4, 2); ctx.fill();

  const iconX = tx + tw * f;
  ctx.save();
  ctx.translate(iconX, ty - 1);
  if (flipRight) ctx.scale(-1, 1);
  ctx.font = '15px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(vehIcon, 0, 0);
  ctx.restore();
  ctx.restore();
}

export function drawActiveZoneBadge(ctx, w, zoneName, accent = '#f59e0b') {
  if (!zoneName) return;
  ctx.save();
  ctx.font = '800 13.5px "Noto Sans Devanagari", "Inter", sans-serif';
  const txt = `📍 ${zoneName}`;
  const tw = ctx.measureText(txt).width;
  const bw = tw + 22, bh = 28;
  ctx.fillStyle = 'rgba(7, 11, 20, 0.9)';
  ctx.strokeStyle = accent; ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.roundRect(w / 2 - bw / 2, 74, bw, bh, 999); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#fef08a'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(txt, w / 2, 89);
  ctx.restore();
}

export function drawMinimalEnding(ctx, w, h, totalKm, timeLabel, totalCost, ctaText, alpha = 1, accent = '#f59e0b') {
  if (alpha <= 0.02) return;
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
  const bw = w - 36, bh = 84, x = 18, y = h - bh - 34;
  ctx.fillStyle = 'rgba(7, 11, 20, 0.92)';
  ctx.strokeStyle = accent; ctx.lineWidth = 2.2;
  ctx.beginPath(); ctx.roundRect(x, y, bw, bh, 16); ctx.fill(); ctx.stroke();
  ctx.font = '900 20px "Inter", "Noto Sans Devanagari", sans-serif';
  ctx.fillStyle = '#ffffff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(`${Math.round(totalKm)} km  •  ${timeLabel}  •  ₹${Number(totalCost || 0).toLocaleString()}`, w / 2, y + 29);
  ctx.font = '700 13.5px "Noto Sans Devanagari", "Inter", sans-serif';
  ctx.fillStyle = '#fde047';
  ctx.fillText(ctaText || 'अगला रूट कौन सा? 👇 कमेंट करें', w / 2, y + 61);
  ctx.restore();
}
