// Dedicated Brand & Layer Configurations for all 4 Channels

export const CHANNELS = {
  jaunpur: {
    id: 'jaunpur',
    name: 'Jaunpur Ki Life',
    tagline: 'तहसील • विधानसभा • ब्लॉक • लोकल रूट्स',
    badge: '42K FB',
    emoji: '🟠',
    accent: '#f59e0b',
    unit: 'km',
    currency: '₹',
    lang: 'hi',
    countryCode: 'in',
    defaultCenter: [82.685, 25.752],
    defaultZoom: 11.4,
    defaultStart: { name: 'जौनपुर शाही पुल', lat: 25.74944, lng: 82.68494 },
    defaultEnd: { name: 'मुंगरा बादशाहपुर', lat: 25.6626, lng: 82.1955 },
    defaultHook: 'शाही पुल → मुंगरा बादशाहपुर (कितना खर्च?)',
    defaultEndingCta: 'अगला रूट कौन सा? 👇 कमेंट करें',
    defaultDuration: 18,
    defaultTimeLabel: '1h 15m',
    defaultCost: 180,
    hookGrad: 'royal_gold',
    layerSlots: [
      { key: 'tehsil', label: '🏛️ Tehsil Wise', kind: 'polygon', desc: 'तहसील सीमा (सदर, मछलीशहर, बदलापुर आदि)' },
      { key: 'mla', label: '🗳️ Vidhan Sabha (MLA)', kind: 'polygon', desc: 'India_AC.json या विधानसभा क्षेत्र' },
      { key: 'block', label: '🏘️ Block Wise', kind: 'polygon', desc: 'ब्लॉक / गाँव सीमा GeoJSON' },
      { key: 'rivers', label: '🌊 Rivers Layer', kind: 'line', color: '#38bdf8', desc: 'jaunpur_rivers.geojson' },
      { key: 'railways', label: '🚆 Railways Layer', kind: 'line', color: '#facc15', desc: 'jaunpur_railways.geojson' },
      { key: 'highways', label: '🛣️ Highways Layer', kind: 'line', color: '#fb7185', desc: 'jaunpur_highways.geojson' }
    ]
  },
  up: {
    id: 'up',
    name: 'UP Ki Life',
    tagline: '75 ज़िले • हाईवे • ट्रेन रूट्स',
    badge: 'UP',
    emoji: '🔵',
    accent: '#38bdf8',
    unit: 'km',
    currency: '₹',
    lang: 'hi',
    countryCode: 'in',
    defaultCenter: [80.9462, 26.8467],
    defaultZoom: 7.4,
    defaultStart: { name: 'जौनपुर जंक्शन', lat: 25.7618, lng: 82.6996 },
    defaultEnd: { name: 'लखनऊ चारबाग', lat: 26.8318, lng: 80.9191 },
    defaultHook: 'जौनपुर → लखनऊ: Car या Train?',
    defaultEndingCta: 'अगले 2 ज़िले? 👇 कमेंट करें',
    defaultDuration: 20,
    defaultTimeLabel: '4h 10m',
    defaultCost: 350,
    hookGrad: 'cyan_gold',
    layerSlots: [
      { key: 'districts', label: '🗺️ UP Districts (75)', kind: 'polygon', desc: 'यूपी के 75 ज़िले GeoJSON' },
      { key: 'divisions', label: '🏛️ Divisions (मंडल)', kind: 'polygon', desc: 'मंडल सीमा GeoJSON' },
      { key: 'railways', label: '🚆 Railways Layer', kind: 'line', color: '#facc15', desc: 'UP रेल नेटवर्क' },
      { key: 'highways', label: '🛣️ Expressways', kind: 'line', color: '#fb7185', desc: 'एक्सप्रेसवे / हाईवे' }
    ]
  },
  bharat: {
    id: 'bharat',
    name: 'Bharat Ki Life',
    tagline: '28 राज्य • Car → Train → Flight',
    badge: 'INDIA',
    emoji: '🟢',
    accent: '#22c55e',
    unit: 'km',
    currency: '₹',
    lang: 'hi',
    countryCode: 'in',
    defaultCenter: [78.9629, 22.5937],
    defaultZoom: 5.0,
    defaultStart: { name: 'वाराणसी, UP', lat: 25.3176, lng: 82.9739 },
    defaultEnd: { name: 'नई दिल्ली', lat: 28.6139, lng: 77.2090 },
    defaultHook: 'वाराणसी → दिल्ली: सबसे सस्ता रास्ता?',
    defaultEndingCta: 'अगला शहर? 👇 कमेंट करें',
    defaultDuration: 22,
    defaultTimeLabel: '1h 25m',
    defaultCost: 4200,
    hookGrad: 'sunset_fire',
    layerSlots: [
      { key: 'states', label: '🇮🇳 Indian States', kind: 'polygon', desc: 'राज्य सीमा GeoJSON' },
      { key: 'highways', label: '🛣️ Golden Quad / NH', kind: 'line', color: '#fb7185', desc: 'नेशनल हाईवे' },
      { key: 'railways', label: '🚆 Rail Corridor', kind: 'line', color: '#facc15', desc: 'मुख्य रेल मार्ग' }
    ]
  },
  routemath: {
    id: 'routemath',
    name: 'Route Math',
    tagline: 'US & Global • Drive vs Fly • Cost & Time',
    badge: 'GLOBAL',
    emoji: '🟣',
    accent: '#a855f7',
    unit: 'mi',
    currency: '$',
    lang: 'en',
    countryCode: 'us',
    defaultCenter: [-95.7129, 37.0902],
    defaultZoom: 4.1,
    defaultStart: { name: 'New York City', lat: 40.7128, lng: -74.0060 },
    defaultEnd: { name: 'Miami, FL', lat: 25.7617, lng: -80.1918 },
    defaultHook: 'NYC → Miami: Drive vs Fly?',
    defaultEndingCta: 'Next route? 👇 Drop 2 cities',
    defaultDuration: 20,
    defaultTimeLabel: '3h 10m',
    defaultCost: 220,
    hookGrad: 'pure_white',
    layerSlots: [
      { key: 'us_states', label: '🇺🇸 US States / Regions', kind: 'polygon', desc: 'US States or World GeoJSON' },
      { key: 'corridors', label: '🛣️ Interstates / Air', kind: 'line', color: '#38bdf8', desc: 'Optional corridor GeoJSON' }
    ]
  }
};

export const CHANNEL_LIST = [
  CHANNELS.jaunpur,
  CHANNELS.up,
  CHANNELS.bharat,
  CHANNELS.routemath
];

export const POLYGON_PALETTE = [
  '#38bdf8', '#f59e0b', '#22c55e', '#a855f7',
  '#fb7185', '#14b8a6', '#eab308', '#6366f1',
  '#f97316', '#ec4899', '#84cc16', '#06b6d4'
];

export const HOOK_GRADIENTS = {
  royal_gold: ['#fef08a', '#facc15', '#ea580c'],
  cyan_gold: ['#67e8f9', '#38bdf8', '#facc15'],
  sunset_fire: ['#fde047', '#fb923c', '#f43f5e'],
  emerald: ['#bbf7d0', '#22c55e', '#06b6d4'],
  pure_white: ['#ffffff', '#e2e8f0', '#94a3b8']
};
