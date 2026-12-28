export const JAUNPUR_CONFIG = {
  id: 'jaunpur',
  name: 'Jaunpur Ki Life',
  unit: 'km',
  currency: '₹',
  lang: 'hi',
  countryCode: 'in',
  defaultCenter: [82.685, 25.752],
  defaultZoom: 11.2,
  defaultStart: { name: 'जौनपुर शाही पुल', lat: 25.74944, lng: 82.68494 },
  defaultEnd: { name: 'मुंगरा बादशाहपुर', lat: 25.6626, lng: 82.1955 },
  defaultHook: 'शाही पुल → मुंगरा बादशाहपुर (कितना खर्च?)',
  defaultEndingCta: 'अगला रूट कौन सा? 👇 कमेंट करें',
  layerSlots: [
    { key: 'tehsil', label: '🏛️ Tehsil Wise', kind: 'polygon', desc: 'जौनपुर तहसील GeoJSON' },
    { key: 'mla', label: '🗳️ Vidhan Sabha (MLA)', kind: 'polygon', desc: 'India_AC.json / विधानसभा क्षेत्र' },
    { key: 'block', label: '🏘️ Block Wise', kind: 'polygon', desc: 'ब्लॉक / गाँव सीमा GeoJSON' },
    { key: 'rivers', label: '🌊 Rivers Layer', kind: 'line', color: '#38bdf8', desc: 'jaunpur_rivers.geojson' },
    { key: 'railways', label: '🚆 Railways Layer', kind: 'line', color: '#facc15', desc: 'jaunpur_railways.geojson' },
    { key: 'highways', label: '🛣️ Highways Layer', kind: 'line', color: '#fb7185', desc: 'jaunpur_highways.geojson' }
  ]
};

export const HOOK_GRADIENTS = {
  electric_blue: ['#e0f2fe', '#38bdf8', '#2563eb'],
  blue_gold: ['#38bdf8', '#fde047', '#f59e0b'],
  royal_gold: ['#fef08a', '#facc15', '#ea580c'],
  cyan_gold: ['#67e8f9', '#38bdf8', '#facc15'],
  sunset_fire: ['#fde047', '#fb923c', '#f43f5e'],
  emerald: ['#bbf7d0', '#22c55e', '#06b6d4'],
  pure_white: ['#ffffff', '#e2e8f0', '#94a3b8']
};

export const POLYGON_PALETTE = [
  '#38bdf8', '#f59e0b', '#22c55e', '#a855f7',
  '#fb7185', '#14b8a6', '#eab308', '#6366f1',
  '#f97316', '#ec4899', '#84cc16', '#06b6d4'
];
