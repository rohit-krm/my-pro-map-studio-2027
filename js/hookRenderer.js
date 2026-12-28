import { HOOK_GRADIENTS } from './config.js';
import { KM_TO_MI } from './routeMath.js';

function easeOutBack(x) {
  const c1 = 1.70158, c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
}

function drawPinCircle(ctx, x, y, radius, label, color, mediaEl, scale = 1, bigText = '') {
  if (scale <= 0.02) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);

  // Soft outer pulse ring
  ctx.strokeStyle = color;
  ctx.lineWidth = 3;
  ctx.globalAlpha = 0.5;
  ctx.beginPath();
  ctx.arc(0, 0, radius + 9, 0, Math.PI * 2);
  ctx.stroke();
  ctx.globalAlpha = 1;

  // Drop shadow & dark pin disc
  ctx.shadowColor = 'rgba(0,0,0,0.75)';
  ctx.shadowBlur = 18;
  ctx.fillStyle = '#0f172a';
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowBlur = 0;

  // Clipped Image / Video inside pin
  if (mediaEl) {
    const iw = mediaEl.videoWidth || mediaEl.naturalWidth || mediaEl.width || 0;
    const ih = mediaEl.videoHeight || mediaEl.naturalHeight || mediaEl.height || 0;
    if (iw > 0 && ih > 0) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(0, 0, radius - 3, 0, Math.PI * 2);
      ctx.clip();
      const sc = Math.max((radius * 2) / iw, (radius * 2) / ih);
      ctx.drawImage(mediaEl, -(iw * sc) / 2, -(ih * sc) / 2, iw * sc, ih * sc);
      ctx.restore();
    }
  } else if (bigText) {
    ctx.fillStyle = color;
    ctx.font = `800 ${Math.round(radius * 0.65)}px "Inter", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(bigText.slice(0, 4), 0, 1);
  } else {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(0, 0, radius * 0.34, 0, Math.PI * 2);
    ctx.fill();
  }

  // Crisp glowing ring border
  ctx.strokeStyle = color;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.stroke();

  // Bold shadowed label right underneath
  if (label) {
    ctx.font = '800 18px "Noto Sans Devanagari", "Inter", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    const tw = ctx.measureText(label).width;
    const bw = tw + 22, bh = 30;
    ctx.fillStyle = 'rgba(7, 11, 20, 0.90)';
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.roundRect(-bw / 2, radius + 10, bw, bh, 8);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.shadowColor = 'rgba(0,0,0,0.85)';
    ctx.shadowBlur = 8;
    ctx.fillText(label, 0, radius + 15);
  }
  ctx.restore();
}

export function drawHookTitle(ctx, w, title, gradKey = 'royal_gold', fontSize = 28, alpha = 1) {
  if (!title || alpha <= 0.01) return;
  const stops = HOOK_GRADIENTS[gradKey] || HOOK_GRADIENTS.royal_gold;
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
  ctx.font = `900 ${fontSize}px "Noto Sans Devanagari", "Poppins", "Inter", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';

  const maxW = w - 44;
  const words = title.split(/\s+/);
  const lines = [];
  let line = '';
  for (const wd of words) {
    const test = line ? `${line} ${wd}` : wd;
    if (ctx.measureText(test).width > maxW && line) {
      lines.push(line);
      line = wd;
    } else line = test;
  }
  if (line) lines.push(line);

  const lineH = fontSize * 1.25;
  const y0 = 64;
  const boxW = Math.min(w - 28, Math.max(...lines.map((l) => ctx.measureText(l).width)) + 36);
  const boxH = lines.length * lineH + 22;

  ctx.fillStyle = 'rgba(5, 9, 18, 0.72)';
  ctx.strokeStyle = stops[1];
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(w / 2 - boxW / 2, y0 - 10, boxW, boxH, 14);
  ctx.fill();
  ctx.stroke();

  const grad = ctx.createLinearGradient(w / 2 - boxW / 2, y0, w / 2 + boxW / 2, y0 + boxH);
  grad.addColorStop(0, stops[0]);
  grad.addColorStop(0.5, stops[1]);
  grad.addColorStop(1, stops[2]);

  ctx.shadowColor = 'rgba(0,0,0,0.9)';
  ctx.shadowBlur = 14;
  ctx.fillStyle = grad;
  lines.forEach((l, i) => ctx.fillText(l, w / 2, y0 + i * lineH));
  ctx.restore();
}

export function drawNeonPath(ctx, map, coords, progress = 1, glowColor = '#00f0ff') {
  if (!coords || coords.length < 2 || progress <= 0.001) return null;
  const endIdx = Math.max(1, Math.floor((coords.length - 1) * Math.min(1, progress)));
  const pts = [];
  for (let i = 0; i <= endIdx; i++) {
    pts.push(map.project(coords[i]));
  }
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // Outer neon glow
  ctx.strokeStyle = glowColor;
  ctx.lineWidth = 10;
  ctx.globalAlpha = 0.35;
  ctx.beginPath();
  pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
  ctx.stroke();

  // Mid saturated core
  ctx.globalAlpha = 0.92;
  ctx.lineWidth = 5;
  ctx.strokeStyle = glowColor;
  ctx.stroke();

  // Hot white laser center
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#ffffff';
  ctx.stroke();

  // Leading head spark
  const tip = pts[pts.length - 1];
  ctx.fillStyle = '#ffffff';
  ctx.shadowColor = glowColor;
  ctx.shadowBlur = 18;
  ctx.beginPath();
  ctx.arc(tip.x, tip.y, 6, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  return tip;
}

export function drawLiveHud(ctx, w, channel, kmDone, totalKm, timeLabel, totalCost, frac) {
  const disp = channel.unit === 'mi' ? Math.round(kmDone * KM_TO_MI) : Math.round(kmDone);
  const dispTotal = channel.unit === 'mi' ? Math.round(totalKm * KM_TO_MI) : Math.round(totalKm);
  const costNow = Math.round(totalCost * Math.max(0, Math.min(1, frac)));

  ctx.save();
  const bw = w - 32;
  const x = 16, y = 16, bh = 46;
  ctx.fillStyle = 'rgba(7, 11, 20, 0.86)';
  ctx.strokeStyle = channel.accent;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.roundRect(x, y, bw, bh, 12);
  ctx.fill();
  ctx.stroke();

  // Progress bar line at bottom
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  ctx.fillRect(x + 12, y + bh - 6, bw - 24, 3);
  ctx.fillStyle = channel.accent;
  ctx.fillRect(x + 12, y + bh - 6, (bw - 24) * Math.max(0, Math.min(1, frac)), 3);

  ctx.font = '800 14px "Inter", "Noto Sans Devanagari", sans-serif';
  ctx.fillStyle = '#ffffff';
  ctx.textBaseline = 'middle';

  ctx.textAlign = 'left';
  ctx.fillText(`📍 ${disp}/${dispTotal} ${channel.unit}`, x + 14, y + 20);

  ctx.textAlign = 'center';
  ctx.fillStyle = '#cbd5e1';
  ctx.fillText(`⏱ ${timeLabel || '--'}`, w / 2, y + 20);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#fde047';
  ctx.fillText(`💰 ${channel.currency}${costNow.toLocaleString()}`, x + bw - 14, y + 20);
  ctx.restore();
}

export function drawActiveZoneBadge(ctx, w, zoneName, accent = '#facc15', alpha = 1) {
  if (!zoneName || alpha <= 0.02) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.font = '800 15px "Noto Sans Devanagari", "Inter", sans-serif';
  const txt = `📍 ${zoneName}`;
  const tw = ctx.measureText(txt).width;
  const bw = tw + 26, bh = 32;
  const x = w / 2 - bw / 2, y = 74;
  ctx.fillStyle = 'rgba(9, 13, 22, 0.9)';
  ctx.strokeStyle = accent;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(x, y, bw, bh, 999);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#fef08a';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(txt, w / 2, y + bh / 2 + 1);
  ctx.restore();
}

export function drawPromoBanner(ctx, x, y, text, accent = '#facc15') {
  ctx.save();
  ctx.font = '800 13px "Noto Sans Devanagari", "Inter", sans-serif';
  const tw = ctx.measureText(text).width;
  const bw = Math.max(92, tw + 26), bh = 34;
  const bx = x - bw / 2, by = y - bh - 16;

  // Metallic poles
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(x - bw * 0.25, y); ctx.lineTo(x - bw * 0.25, by + bh);
  ctx.moveTo(x + bw * 0.25, y); ctx.lineTo(x + bw * 0.25, by + bh);
  ctx.stroke();

  // Glowing billboard
  ctx.shadowColor = accent;
  ctx.shadowBlur = 12;
  ctx.fillStyle = '#0f172a';
  ctx.strokeStyle = accent;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(bx, by, bw, bh, 8);
  ctx.fill();
  ctx.stroke();
  ctx.shadowBlur = 0;

  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.roundRect(x - 28, by - 8, 56, 14, 999);
  ctx.fill();
  ctx.font = '800 8px "Inter", sans-serif';
  ctx.fillStyle = '#090d16';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('📢 PROMO', x, by - 1);

  ctx.font = '800 13px "Noto Sans Devanagari", "Inter", sans-serif';
  ctx.fillStyle = '#fef08a';
  ctx.fillText(text, x, by + bh / 2 + 2);
  ctx.restore();
}

export function drawMinimalEnding(ctx, w, h, channel, totalKm, timeLabel, totalCost, ctaText, alpha = 1) {
  if (alpha <= 0.02) return;
  const disp = channel.unit === 'mi' ? Math.round(totalKm * KM_TO_MI) : Math.round(totalKm);
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha));

  const bw = w - 48, bh = 88;
  const x = 24, y = h - bh - 44;
  ctx.fillStyle = 'rgba(7, 11, 20, 0.90)';
  ctx.strokeStyle = channel.accent;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.roundRect(x, y, bw, bh, 16);
  ctx.fill();
  ctx.stroke();

  // 3 big bold stats only
  ctx.font = '900 22px "Inter", "Noto Sans Devanagari", sans-serif';
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`${disp} ${channel.unit}  •  ${timeLabel}  •  ${channel.currency}${Number(totalCost || 0).toLocaleString()}`, w / 2, y + 32);

  // 1-line CTA
  ctx.font = '700 14px "Noto Sans Devanagari", "Inter", sans-serif';
  ctx.fillStyle = '#fde047';
  ctx.fillText(ctaText || channel.defaultEndingCta, w / 2, y + 65);
  ctx.restore();
}

export { drawPinCircle, easeOutBack };

export function drawChannelBrandBadge(ctx, w, brand, logoImg, accent = '#f59e0b') {
  const name = (brand?.display_name || '').trim();
  const wm = (brand?.watermark || '').trim();
  if (!name && !logoImg && !wm) return;

  ctx.save();
  if (logoImg || name) {
    const x = 16, y = 72;
    const h = 30;
    ctx.font = '800 12px "Inter", "Noto Sans Devanagari", sans-serif';
    const tw = name ? ctx.measureText(name).width : 0;
    const bw = (logoImg ? 26 : 0) + (name ? tw + 18 : 10);
    ctx.fillStyle = 'rgba(7, 11, 20, 0.78)';
    ctx.strokeStyle = accent;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect(x, y, bw, h, 999);
    ctx.fill();
    ctx.stroke();

    if (logoImg && logoImg.complete && logoImg.naturalWidth > 0) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(x + 15, y + 15, 11, 0, Math.PI * 2);
      ctx.clip();
      ctx.drawImage(logoImg, x + 4, y + 4, 22, 22);
      ctx.restore();
    }
    if (name) {
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(name, x + (logoImg ? 32 : 10), y + 15.5);
    }
  }
  if (wm) {
    ctx.font = '700 12px "Inter", "Noto Sans Devanagari", sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.52)';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillText(wm, w - 16, ctx.canvas.height - 14);
  }
  ctx.restore();
}

export function drawVehicleBadge(ctx, x, y, mode = 'road', accent = '#f59e0b', bearDeg = 0) {
  const iconMap = {
    road: '🚗',
    bike: '🏍️',
    bus: '🚌',
    train: '🚆',
    flight: '✈️',
    heli: '🚁'
  };
  ctx.save();
  ctx.translate(x, y);
  ctx.shadowColor = accent;
  ctx.shadowBlur = 16;
  ctx.fillStyle = '#090d16';
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.arc(0, 0, 16, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.shadowBlur = 0;

  ctx.font = '18px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(iconMap[mode] || '🚗', 0, 1);
  ctx.restore();
}
