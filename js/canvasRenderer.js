import { HOOK_GRADIENTS } from './config.js';

export function easeOutBack(x) {
  const c1 = 1.70158, c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
}

export function easeInOutCubic(t) {
  const x = Math.max(0, Math.min(1, t));
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

// Expanding Radar / Water-Bubble Ripple Pin with Image or Video inside!
export function drawRadarPin(ctx, x, y, baseRadius, label, color, mediaEl, scale = 1, sec = 0, bigText = '') {
  if (scale <= 0.02) return;
  const r = baseRadius * scale;
  ctx.save();
  ctx.translate(x, y);

  // 3 continuous expanding water-ripple / radar waves!
  for (let i = 0; i < 3; i++) {
    const phase = ((sec * 0.85) + i / 3) % 1;
    const waveR = r + phase * (r * 1.45 + 16);
    const waveAlpha = (1 - phase) * 0.65;
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(1.2, 3.2 * (1 - phase));
    ctx.globalAlpha = waveAlpha;
    ctx.beginPath();
    ctx.arc(0, 0, waveR, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  // Main disc with drop shadow
  ctx.shadowColor = 'rgba(0,0,0,0.78)';
  ctx.shadowBlur = 16;
  ctx.fillStyle = '#0b1220';
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowBlur = 0;

  // Image or live Video clipped inside circle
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

  // Crisp glowing ring
  ctx.strokeStyle = color;
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.stroke();

  // Bold shadowed label directly below pin
  if (label) {
    ctx.font = '800 16px "Noto Sans Devanagari", "Inter", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const tw = ctx.measureText(label).width;
    const bw = tw + 22, bh = 28;
    const ly = r + 18;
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

export function drawNeonLaser(ctx, map, coords, progress = 1, glowColor = '#00f0ff') {
  if (!coords || coords.length < 2 || progress <= 0.002) return;
  const endIdx = Math.max(1, Math.floor((coords.length - 1) * Math.min(1, progress)));
  const pts = [];
  for (let i = 0; i <= endIdx; i++) pts.push(map.project(coords[i]));
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  ctx.strokeStyle = glowColor;
  ctx.lineWidth = 11;
  ctx.globalAlpha = 0.32;
  ctx.beginPath();
  pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
  ctx.stroke();

  ctx.globalAlpha = 0.95;
  ctx.lineWidth = 4.8;
  ctx.stroke();

  ctx.lineWidth = 2;
  ctx.strokeStyle = '#ffffff';
  ctx.stroke();

  const tip = pts[pts.length - 1];
  ctx.fillStyle = '#ffffff';
  ctx.shadowColor = glowColor;
  ctx.shadowBlur = 18;
  ctx.beginPath();
  ctx.arc(tip.x, tip.y, 5.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

export function drawHookTitle(ctx, w, title, gradKey = 'royal_gold', fontSize = 24, alpha = 1) {
  if (!title || alpha <= 0.01) return;
  const stops = HOOK_GRADIENTS[gradKey] || HOOK_GRADIENTS.royal_gold;
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
  ctx.font = `900 ${fontSize}px "Noto Sans Devanagari", "Inter", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';

  const maxW = w - 40;
  const words = title.split(/\s+/);
  const lines = [];
  let line = '';
  for (const wd of words) {
    const test = line ? `${line} ${wd}` : wd;
    if (ctx.measureText(test).width > maxW && line) { lines.push(line); line = wd; }
    else line = test;
  }
  if (line) lines.push(line);

  const lineH = fontSize * 1.28;
  const y0 = 26;
  const boxW = Math.min(w - 24, Math.max(...lines.map((l) => ctx.measureText(l).width)) + 34);
  const boxH = lines.length * lineH + 20;

  ctx.fillStyle = 'rgba(5, 9, 18, 0.78)';
  ctx.strokeStyle = stops[1];
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(w / 2 - boxW / 2, y0 - 8, boxW, boxH, 14);
  ctx.fill();
  ctx.stroke();

  const grad = ctx.createLinearGradient(w / 2 - boxW / 2, y0, w / 2 + boxW / 2, y0 + boxH);
  grad.addColorStop(0, stops[0]);
  grad.addColorStop(0.5, stops[1]);
  grad.addColorStop(1, stops[2]);
  ctx.fillStyle = grad;
  lines.forEach((l, i) => ctx.fillText(l, w / 2, y0 + i * lineH));
  ctx.restore();
}

// Creative Highway Overhead Signboard (from Old App — exact text!)
export function drawHighwayStopBoard(ctx, x, y, name, color = 'green', passed = false) {
  if (!name) return;
  ctx.save();
  ctx.font = '800 14px "Noto Sans Devanagari", "Inter", sans-serif';
  const tw = ctx.measureText(name).width;
  const bw = Math.max(76, tw + 24), bh = 30;
  const bx = x - bw / 2, by = y - bh - 18;

  // Twin metallic highway signboard poles
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(x - bw * 0.28, y); ctx.lineTo(x - bw * 0.28, by + bh);
  ctx.moveTo(x + bw * 0.28, y); ctx.lineTo(x + bw * 0.28, by + bh);
  ctx.stroke();

  const isYellow = color === 'yellow';
  ctx.shadowColor = 'rgba(0,0,0,0.65)';
  ctx.shadowBlur = 10;
  ctx.fillStyle = isYellow ? '#facc15' : '#15803d';
  ctx.strokeStyle = passed ? '#38bdf8' : '#ffffff';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(bx, by, bw, bh, 7);
  ctx.fill();
  ctx.stroke();
  ctx.shadowBlur = 0;

  ctx.fillStyle = isYellow ? '#090d16' : '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(name, x, by + bh / 2 + 1);
  ctx.restore();
}

export function drawPromoBillboard(ctx, x, y, text, accent = '#facc15') {
  if (!text) return;
  ctx.save();
  ctx.font = '800 14px "Noto Sans Devanagari", "Inter", sans-serif';
  const tw = ctx.measureText(text).width;
  const bw = Math.max(98, tw + 28), bh = 36;
  const bx = x - bw / 2, by = y - bh - 18;

  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 2.8;
  ctx.beginPath();
  ctx.moveTo(x - bw * 0.26, y); ctx.lineTo(x - bw * 0.26, by + bh);
  ctx.moveTo(x + bw * 0.26, y); ctx.lineTo(x + bw * 0.26, by + bh);
  ctx.stroke();

  ctx.shadowColor = accent;
  ctx.shadowBlur = 14;
  const bg = ctx.createLinearGradient(bx, by, bx + bw, by + bh);
  bg.addColorStop(0, '#1e1b4b');
  bg.addColorStop(1, '#3b0764');
  ctx.fillStyle = bg;
  ctx.strokeStyle = accent;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.roundRect(bx, by, bw, bh, 8);
  ctx.fill();
  ctx.stroke();
  ctx.shadowBlur = 0;

  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.roundRect(x - 30, by - 9, 60, 15, 999);
  ctx.fill();
  ctx.font = '800 8.5px "Inter", sans-serif';
  ctx.fillStyle = '#090d16';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('📢 PROMO', x, by - 1);

  ctx.font = '800 14px "Noto Sans Devanagari", "Inter", sans-serif';
  ctx.fillStyle = '#fef08a';
  ctx.fillText(text, x, by + bh / 2 + 2);
  ctx.restore();
}

// Draggable, Resizable, Transparency-Controlled CIRCULAR Logo
export function drawDraggableCircleLogo(ctx, w, h, brand, logoImg) {
  const mode = brand.mode || 'logo_text'; // 'logo_only' | 'logo_text' | 'text_only'
  const showLogo = (mode === 'logo_only' || mode === 'logo_text') && logoImg && logoImg.complete && logoImg.naturalWidth > 0;
  const showText = (mode === 'text_only' || mode === 'logo_text') && (brand.display_name || '').trim();
  if (!showLogo && !showText) return null;

  const size = Number(brand.size) || 44;
  const alpha = Math.max(0.1, Math.min(1, Number(brand.opacity ?? 0.92)));
  const cx = Math.round(w * ((brand.xPct ?? 14) / 100));
  const cy = Math.round(h * ((brand.yPct ?? 16) / 100));
  const accent = brand.accent || '#f59e0b';

  ctx.save();
  ctx.globalAlpha = alpha;

  let hitRect = { x: cx - size / 2, y: cy - size / 2, w: size, h: size };

  if (showLogo && !showText) {
    // Pure crisp circular logo
    const r = size / 2;
    ctx.shadowColor = 'rgba(0,0,0,0.6)';
    ctx.shadowBlur = 10;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = '#0f172a';
    ctx.fill();
    ctx.shadowBlur = 0;

    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r - 2, 0, Math.PI * 2);
    ctx.clip();
    const sc = Math.max(size / logoImg.naturalWidth, size / logoImg.naturalHeight);
    ctx.drawImage(logoImg, cx - (logoImg.naturalWidth * sc) / 2, cy - (logoImg.naturalHeight * sc) / 2, logoImg.naturalWidth * sc, logoImg.naturalHeight * sc);
    ctx.restore();

    ctx.strokeStyle = accent;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
  } else {
    // Pill with circular logo + text OR text only
    const name = (brand.display_name || '').trim();
    const fontSize = Math.max(11, Math.round(size * 0.34));
    ctx.font = `800 ${fontSize}px "Inter", "Noto Sans Devanagari", sans-serif`;
    const tw = showText ? ctx.measureText(name).width : 0;
    const ph = Math.max(30, size);
    const pw = (showLogo ? size + 8 : 12) + tw + 14;
    const x0 = cx - pw / 2, y0 = cy - ph / 2;
    hitRect = { x: x0, y: y0, w: pw, h: ph };

    ctx.fillStyle = 'rgba(7, 11, 20, 0.82)';
    ctx.strokeStyle = accent;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.roundRect(x0, y0, pw, ph, 999);
    ctx.fill();
    ctx.stroke();

    if (showLogo) {
      const lr = (ph - 8) / 2;
      const lcx = x0 + 4 + lr;
      ctx.save();
      ctx.beginPath();
      ctx.arc(lcx, cy, lr, 0, Math.PI * 2);
      ctx.clip();
      const sc = Math.max((lr * 2) / logoImg.naturalWidth, (lr * 2) / logoImg.naturalHeight);
      ctx.drawImage(logoImg, lcx - (logoImg.naturalWidth * sc) / 2, cy - (logoImg.naturalHeight * sc) / 2, logoImg.naturalWidth * sc, logoImg.naturalHeight * sc);
      ctx.restore();
    }
    if (showText) {
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(name, x0 + (showLogo ? ph + 2 : 14), cy + 1);
    }
  }
  ctx.restore();
  return hitRect;
}

export function drawLiveHud(ctx, w, kmDone, totalKm, timeLabel, totalCost, frac, accent = '#f59e0b') {
  const disp = Math.round(kmDone), dispTotal = Math.round(totalKm);
  const costNow = Math.round((Number(totalCost) || 0) * Math.max(0, Math.min(1, frac)));
  ctx.save();
  const bw = w - 28, x = 14, y = 14, bh = 44;
  ctx.fillStyle = 'rgba(7, 11, 20, 0.88)';
  ctx.strokeStyle = accent;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.roundRect(x, y, bw, bh, 12);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  ctx.fillRect(x + 12, y + bh - 6, bw - 24, 3);
  ctx.fillStyle = accent;
  ctx.fillRect(x + 12, y + bh - 6, (bw - 24) * Math.max(0, Math.min(1, frac)), 3);

  ctx.font = '800 13.5px "Inter", "Noto Sans Devanagari", sans-serif';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffffff'; ctx.textAlign = 'left';
  ctx.fillText(`📍 ${disp}/${dispTotal} km`, x + 14, y + 19);
  ctx.fillStyle = '#cbd5e1'; ctx.textAlign = 'center';
  ctx.fillText(`⏱ ${timeLabel || '--'}`, w / 2, y + 19);
  ctx.fillStyle = '#fde047'; ctx.textAlign = 'right';
  ctx.fillText(`💰 ₹${costNow.toLocaleString()}`, x + bw - 14, y + 19);
  ctx.restore();
}

export function drawActiveZoneBadge(ctx, w, zoneName, accent = '#f59e0b') {
  if (!zoneName) return;
  ctx.save();
  ctx.font = '800 14px "Noto Sans Devanagari", "Inter", sans-serif';
  const txt = `📍 ${zoneName}`;
  const tw = ctx.measureText(txt).width;
  const bw = tw + 24, bh = 30;
  ctx.fillStyle = 'rgba(7, 11, 20, 0.9)';
  ctx.strokeStyle = accent;
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.roundRect(w / 2 - bw / 2, 66, bw, bh, 999);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#fef08a';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(txt, w / 2, 82);
  ctx.restore();
}

export function drawMinimalEnding(ctx, w, h, totalKm, timeLabel, totalCost, ctaText, alpha = 1, accent = '#f59e0b') {
  if (alpha <= 0.02) return;
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
  const bw = w - 40, bh = 86, x = 20, y = h - bh - 36;
  ctx.fillStyle = 'rgba(7, 11, 20, 0.92)';
  ctx.strokeStyle = accent;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.roundRect(x, y, bw, bh, 16);
  ctx.fill();
  ctx.stroke();
  ctx.font = '900 21px "Inter", "Noto Sans Devanagari", sans-serif';
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`${Math.round(totalKm)} km  •  ${timeLabel}  •  ₹${Number(totalCost || 0).toLocaleString()}`, w / 2, y + 30);
  ctx.font = '700 14px "Noto Sans Devanagari", "Inter", sans-serif';
  ctx.fillStyle = '#fde047';
  ctx.fillText(ctaText || 'अगला रूट कौन सा? 👇 कमेंट करें', w / 2, y + 63);
  ctx.restore();
}

export function draw2DCarFallback(ctx, x, y, scale = 1, color = '#f59e0b') {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.shadowColor = 'rgba(0,0,0,0.65)';
  ctx.shadowBlur = 10;
  ctx.fillStyle = color;
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(-14, -24, 28, 48, 8);
  ctx.fill();
  ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#0f172a';
  ctx.beginPath();
  ctx.roundRect(-10, -14, 20, 12, 4);
  ctx.fill();
  ctx.fillStyle = '#fef08a';
  ctx.fillRect(-10, -23, 6, 3);
  ctx.fillRect(4, -23, 6, 3);
  ctx.restore();
}
