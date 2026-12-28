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

// Premium Radar Pin (Clean sleek frosted label pill — no loud boxy borders)
export function drawRadarPin(ctx, x, y, baseRadius, label, color, mediaEl, scale = 1, sec = 0, bigText = '', w = 360) {
  if (scale <= 0.02 || !Number.isFinite(x) || !Number.isFinite(y)) return;
  const r = baseRadius * scale;
  ctx.save();
  ctx.translate(x, y);

  for (let i = 0; i < 3; i++) {
    const phase = ((sec * 0.85) + i / 3) % 1;
    const waveR = r + phase * (r * 1.4 + 14);
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(1.2, 2.8 * (1 - phase));
    ctx.globalAlpha = (1 - phase) * 0.6;
    ctx.beginPath();
    ctx.arc(0, 0, waveR, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  ctx.shadowColor = 'rgba(0,0,0,0.65)';
  ctx.shadowBlur = 14;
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
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.stroke();

  if (label) {
    const fSize = Math.max(12, Math.min(14, Math.round(w * 0.038)));
    ctx.font = `800 ${fSize}px "Noto Sans Devanagari", "Inter", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const tw = ctx.measureText(label).width;
    const bw = tw + 18, bh = 24, ly = r + 16;
    // Clamp label horizontally so it never clips outside screen edges
    let offsetX = 0;
    if (x - bw / 2 < 8) offsetX = 8 - (x - bw / 2);
    else if (x + bw / 2 > w - 8) offsetX = (w - 8) - (x + bw / 2);

    ctx.fillStyle = 'rgba(7, 11, 20, 0.82)';
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(offsetX - bw / 2, ly - bh / 2, bw, bh, 999);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.fillText(label, offsetX, ly + 1);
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

export function drawSleekSUV(ctx, x, y, angRad, scale = 1, tiltDeg = 50, braking = false, wheelSteer = 0) {
  const tiltRatio = Math.max(0, Math.min(1, tiltDeg / 70));
  const squashY = 1 - tiltRatio * 0.22;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angRad);
  ctx.scale(scale, scale * squashY);

  ctx.fillStyle = 'rgba(0,0,0,0.48)';
  ctx.beginPath(); ctx.roundRect(-12, -21 + tiltRatio * 4, 24, 46, 7); ctx.fill();
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(-12.5, 9, 3, 8); ctx.fillRect(9.5, 9, 3, 8);
  const steerAng = Math.max(-0.35, Math.min(0.35, wheelSteer * 1.8));
  [-11, 11].forEach((wx) => {
    ctx.save(); ctx.translate(wx, -13); ctx.rotate(steerAng);
    ctx.fillStyle = '#0f172a'; ctx.fillRect(-1.6, -4, 3.2, 8); ctx.restore();
  });
  ctx.fillStyle = '#ffffff'; ctx.strokeStyle = '#334155'; ctx.lineWidth = 1.4;
  ctx.beginPath(); ctx.roundRect(-10.5, -22, 21, 44, 6); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#0f172a'; ctx.beginPath(); ctx.roundRect(-7.5, -10, 15, 22, 3); ctx.fill();
  ctx.fillStyle = '#f1f5f9'; ctx.beginPath(); ctx.roundRect(-6.5, -3, 13, 11, 2); ctx.fill();
  ctx.fillStyle = '#fef08a'; ctx.fillRect(-8, -21.5, 4.5, 2.2); ctx.fillRect(3.5, -21.5, 4.5, 2.2);
  if (braking) {
    ctx.save(); ctx.shadowColor = '#ef4444'; ctx.shadowBlur = 12; ctx.fillStyle = '#ff1f1f';
    ctx.fillRect(-8.5, 20.5, 5, 2.8); ctx.fillRect(3.5, 20.5, 5, 2.8); ctx.restore();
  } else {
    ctx.fillStyle = '#ef4444'; ctx.fillRect(-8, 19.5, 4.5, 2); ctx.fillRect(3.5, 19.5, 4.5, 2);
  }
  ctx.restore();
}

export function drawTrainCoach(ctx, x, y, angRad, scale = 1, isEngine = false) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angRad);
  ctx.scale(scale, scale);

  ctx.fillStyle = 'rgba(0,0,0,0.48)';
  ctx.beginPath(); ctx.roundRect(-9.5, -18.5, 19, 39, 5); ctx.fill();

  ctx.fillStyle = isEngine ? '#1e3a8a' : '#1d4ed8';
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1.3;
  ctx.beginPath(); ctx.roundRect(-8.5, -19.5, 17, 39, isEngine ? 7 : 3.5); ctx.fill(); ctx.stroke();

  ctx.fillStyle = isEngine ? '#f97316' : '#fb923c';
  ctx.beginPath(); ctx.roundRect(-5.5, -14.5, 11, 29, 2.5); ctx.fill();

  if (isEngine) {
    ctx.fillStyle = '#0f172a';
    ctx.beginPath(); ctx.roundRect(-6, -17.5, 12, 6.5, 3); ctx.fill();
    ctx.fillStyle = '#fef08a';
    ctx.fillRect(-5.5, -19.2, 3.5, 1.8); ctx.fillRect(2, -19.2, 3.5, 1.8);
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

// PREMIUM HOOK TITLE (Clean Floating Typography by default — NO ugly black rectangle/yellow border!)
export function drawHookTitle(ctx, w, h, title, {
  gradKey = 'royal_gold',
  fontSize = 24,
  boxStyle = 'clean_float', // 'clean_float' | 'frosted_glass' | 'minimal_pill'
  yPct = 8,
  alpha = 1
} = {}) {
  if (!title || alpha <= 0.01) return;
  const stops = HOOK_GRADIENTS[gradKey] || HOOK_GRADIENTS.royal_gold;
  const scaledFont = Math.max(15, Math.min(34, Math.round(fontSize * (w / 350))));

  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
  ctx.font = `900 ${scaledFont}px "Noto Sans Devanagari", "Inter", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';

  const maxW = w - 34;
  const words = title.split(/\s+/);
  const lines = [];
  let line = '';
  for (const wd of words) {
    const test = line ? `${line} ${wd}` : wd;
    if (ctx.measureText(test).width > maxW && line) { lines.push(line); line = wd; }
    else line = test;
  }
  if (line) lines.push(line);

  const lineH = scaledFont * 1.28;
  const y0 = Math.round(h * (yPct / 100));
  const textBlockH = lines.length * lineH;
  const boxW = Math.min(w - 24, Math.max(...lines.map((l) => ctx.measureText(l).width)) + 28);

  if (boxStyle === 'clean_float') {
    // Subtle cinematic top vignette gradient behind floating text (NO box, NO border!)
    const vig = ctx.createLinearGradient(0, Math.max(0, y0 - 24), 0, y0 + textBlockH + 34);
    vig.addColorStop(0, 'rgba(3, 7, 18, 0.72)');
    vig.addColorStop(0.65, 'rgba(3, 7, 18, 0.34)');
    vig.addColorStop(1, 'rgba(3, 7, 18, 0)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, Math.max(0, y0 - 24), w, textBlockH + 58);
  } else if (boxStyle === 'frosted_glass') {
    ctx.fillStyle = 'rgba(9, 14, 28, 0.62)';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect(w / 2 - boxW / 2, y0 - 10, boxW, textBlockH + 18, 16);
    ctx.fill();
    ctx.stroke();
  } else if (boxStyle === 'minimal_pill') {
    ctx.fillStyle = 'rgba(5, 9, 18, 0.82)';
    ctx.beginPath();
    ctx.roundRect(w / 2 - boxW / 2, y0 - 8, boxW, textBlockH + 14, 999);
    ctx.fill();
  }

  const grad = ctx.createLinearGradient(w / 2 - boxW / 2, y0, w / 2 + boxW / 2, y0 + textBlockH);
  grad.addColorStop(0, stops[0]);
  grad.addColorStop(0.5, stops[1]);
  grad.addColorStop(1, stops[2]);

  ctx.shadowColor = 'rgba(0, 0, 0, 0.88)';
  ctx.shadowBlur = 14;
  ctx.shadowOffsetY = 2;
  ctx.fillStyle = grad;
  lines.forEach((l, i) => ctx.fillText(l, w / 2, y0 + i * lineH));
  ctx.restore();
}

export function drawHighwayStopBoard(ctx, x, y, name, color = 'green', passed = false) {
  if (!name) return;
  ctx.save();
  ctx.font = '800 13px "Noto Sans Devanagari", "Inter", sans-serif';
  const tw = ctx.measureText(name).width;
  const bw = Math.max(68, tw + 20), bh = 26, bx = x - bw / 2, by = y - bh - 15;
  ctx.strokeStyle = '#cbd5e1'; ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(x - bw * 0.26, y); ctx.lineTo(x - bw * 0.26, by + bh);
  ctx.moveTo(x + bw * 0.26, y); ctx.lineTo(x + bw * 0.26, by + bh);
  ctx.stroke();
  const isYellow = color === 'yellow';
  ctx.shadowColor = 'rgba(0,0,0,0.6)'; ctx.shadowBlur = 8;
  ctx.fillStyle = isYellow ? '#facc15' : '#15803d';
  ctx.strokeStyle = passed ? '#38bdf8' : 'rgba(255,255,255,0.85)'; ctx.lineWidth = 1.6;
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
  ctx.font = '800 13px "Noto Sans Devanagari", "Inter", sans-serif';
  const tw = ctx.measureText(text).width;
  const bw = Math.max(90, tw + 24), bh = 32, bx = x - bw / 2, by = y - bh - 15;
  ctx.strokeStyle = '#e2e8f0'; ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(x - bw * 0.24, y); ctx.lineTo(x - bw * 0.24, by + bh);
  ctx.moveTo(x + bw * 0.24, y); ctx.lineTo(x + bw * 0.24, by + bh);
  ctx.stroke();
  ctx.shadowColor = accent; ctx.shadowBlur = 12;
  const bg = ctx.createLinearGradient(bx, by, bx + bw, by + bh);
  bg.addColorStop(0, '#1e1b4b'); bg.addColorStop(1, '#3b0764');
  ctx.fillStyle = bg; ctx.strokeStyle = accent; ctx.lineWidth = 1.8;
  ctx.beginPath(); ctx.roundRect(bx, by, bw, bh, 8); ctx.fill(); ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.fillStyle = accent;
  ctx.beginPath(); ctx.roundRect(x - 26, by - 8, 52, 14, 999); ctx.fill();
  ctx.font = '800 7.5px "Inter", sans-serif'; ctx.fillStyle = '#090d16';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('📢 PROMO', x, by - 1);
  ctx.font = '800 13px "Noto Sans Devanagari", "Inter", sans-serif'; ctx.fillStyle = '#fef08a';
  ctx.fillText(text, x, by + bh / 2 + 2);
  ctx.restore();
}

export function drawDraggableCircleLogo(ctx, w, h, brand, logoImg) {
  const mode = brand.mode || 'logo_text';
  if (mode === 'none') return null; // Clean No-Watermark / No-Logo mode!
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
    ctx.shadowColor = 'rgba(0,0,0,0.5)'; ctx.shadowBlur = 10;
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fillStyle = '#0f172a'; ctx.fill();
    ctx.shadowBlur = 0;
    ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, r - 2, 0, Math.PI * 2); ctx.clip();
    const sc = Math.max(size / logoImg.naturalWidth, size / logoImg.naturalHeight);
    ctx.drawImage(logoImg, cx - (logoImg.naturalWidth * sc) / 2, cy - (logoImg.naturalHeight * sc) / 2, logoImg.naturalWidth * sc, logoImg.naturalHeight * sc);
    ctx.restore();
    ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 1.6;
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
    ctx.fillStyle = 'rgba(7, 11, 20, 0.72)'; ctx.strokeStyle = 'rgba(255,255,255,0.22)'; ctx.lineWidth = 1.2;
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

// PREMIUM ZERO-OVERLAP LIVE HUD (Responsive spacing + glassmorphism + right-facing vehicle icon)
export function drawLiveHud(ctx, w, kmDone, totalKm, timeLabel, totalCost, frac, routeMode = 'road', accent = '#f59e0b') {
  const f = Math.max(0, Math.min(1, frac));
  const disp = Math.round(kmDone), dispTotal = Math.round(totalKm);
  const totalMins = parseTimeToMinutes(timeLabel);
  const liveTimeStr = formatMinutesLive(totalMins * f);
  const costNow = Math.round((Number(totalCost) || 0) * f);
  const vehIcon = routeMode === 'train' ? '🚆' : routeMode === 'flight' ? '✈️' : '🚗';
  const flipRight = routeMode !== 'flight';

  ctx.save();
  const bw = w - 22, x = 11, y = 11, bh = 52;
  ctx.shadowColor = 'rgba(0,0,0,0.45)';
  ctx.shadowBlur = 14;
  ctx.fillStyle = 'rgba(7, 11, 20, 0.78)';
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.roundRect(x, y, bw, bh, 14);
  ctx.fill();
  ctx.stroke();
  ctx.shadowBlur = 0;

  // Responsive font size so 3 columns NEVER collide even on narrow 300px preview!
  const fSize = Math.max(10.5, Math.min(12.5, Math.round(w * 0.033)));
  ctx.font = `800 ${fSize}px "Inter", "Noto Sans Devanagari", sans-serif`;
  ctx.textBaseline = 'middle';

  ctx.fillStyle = '#f8fafc'; ctx.textAlign = 'left';
  ctx.fillText(`${disp}/${dispTotal} km`, x + 12, y + 17);

  ctx.fillStyle = '#7dd3fc'; ctx.textAlign = 'center';
  ctx.fillText(`⏱ ${liveTimeStr}`, w / 2, y + 17);

  ctx.fillStyle = '#fde047'; ctx.textAlign = 'right';
  ctx.fillText(`₹${costNow.toLocaleString()}`, x + bw - 12, y + 17);

  const tx = x + 14, tw = bw - 28, ty = y + bh - 12;
  ctx.fillStyle = 'rgba(255,255,255,0.16)';
  ctx.beginPath(); ctx.roundRect(tx, ty - 2, tw, 4, 2); ctx.fill();
  ctx.fillStyle = accent;
  ctx.beginPath(); ctx.roundRect(tx, ty - 2, tw * f, 4, 2); ctx.fill();

  const iconX = tx + tw * f;
  ctx.save();
  ctx.translate(iconX, ty - 1);
  if (flipRight) ctx.scale(-1, 1);
  ctx.font = '14px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(vehIcon, 0, 0);
  ctx.restore();
  ctx.restore();
}

export function drawActiveZoneBadge(ctx, w, zoneName) {
  if (!zoneName) return;
  ctx.save();
  const fSize = Math.max(11, Math.min(13, Math.round(w * 0.034)));
  ctx.font = `700 ${fSize}px "Noto Sans Devanagari", "Inter", sans-serif`;
  const txt = `📍 ${zoneName}`;
  const tw = ctx.measureText(txt).width;
  const bw = tw + 20, bh = 25;
  ctx.fillStyle = 'rgba(7, 11, 20, 0.72)';
  ctx.strokeStyle = 'rgba(255,255,255,0.22)'; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.roundRect(w / 2 - bw / 2, 70, bw, bh, 999); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#f8fafc'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(txt, w / 2, 83);
  ctx.restore();
}

export function drawMinimalEnding(ctx, w, h, totalKm, timeLabel, totalCost, ctaText, alpha = 1) {
  if (alpha <= 0.02) return;
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
  const bw = w - 28, bh = 78, x = 14, y = h - bh - 26;
  ctx.shadowColor = 'rgba(0,0,0,0.55)'; ctx.shadowBlur = 18;
  ctx.fillStyle = 'rgba(7, 11, 20, 0.80)';
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)'; ctx.lineWidth = 1.2;
  ctx.beginPath(); ctx.roundRect(x, y, bw, bh, 16); ctx.fill(); ctx.stroke();
  ctx.shadowBlur = 0;

  const topFont = Math.max(14, Math.min(19, Math.round(w * 0.05)));
  ctx.font = `900 ${topFont}px "Inter", "Noto Sans Devanagari", sans-serif`;
  ctx.fillStyle = '#ffffff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(`${Math.round(totalKm)} km  •  ${timeLabel}  •  ₹${Number(totalCost || 0).toLocaleString()}`, w / 2, y + 27);

  const subFont = Math.max(11.5, Math.min(13.5, Math.round(w * 0.036)));
  ctx.font = `700 ${subFont}px "Noto Sans Devanagari", "Inter", sans-serif`;
  ctx.fillStyle = '#fde047';
  ctx.fillText(ctaText || 'अगला रूट कौन सा? 👇 कमेंट करें', w / 2, y + 56);
  ctx.restore();
}
