// Garden City Towers — showroom data.
// Everything a sales team may need to edit lives in this file:
// tower outlines on the photo, unit types, and availability.

export const FLOORS = 38;
export const PHOTO = { src: 'assets/towers.jpg', w: 1024, h: 1280 };

// Each tower is traced on the photo as vertical edges (left → right).
// An edge is [topPoint, bottomPoint] in photo pixels: top = top of floor 38,
// bottom = bottom of floor 1. Floor bands are interpolated between them.
export const TOWERS = [
  {
    id: 'A', name: 'Tower A', side: 'right',
    edges: [[[140, 108], [76, 972]], [[300, 96], [300, 962]], [[362, 92], [362, 960]], [[418, 100], [405, 955]]],
  },
  {
    id: 'B', name: 'Tower B', side: 'left',
    edges: [[[612, 133], [604, 988]], [[830, 118], [835, 985]], [[885, 125], [930, 990]]],
  },
];

export const STREET_TO_FLOOR1 = 14; // metres from street to floor 1 (podium + lobby)
export const FLOOR_HEIGHT = 3.4;
export const elevation = (floor) => Math.round(STREET_TO_FLOOR1 + (floor - 1) * FLOOR_HEIGHT);

// Floor plate slots. Typical floors have four corner residences around the core;
// penthouse floors merge each half into one dual-aspect residence.
export const TYPES = {
  A:  { slot: 'NW', beds: 3, baths: 3, area: 178, label: 'Residence A', view: 'Mountain view', aspect: 'North-west corner' },
  B:  { slot: 'NE', beds: 2, baths: 2, area: 164, label: 'Residence B', view: 'Mountain & park view', aspect: 'North-east corner' },
  C:  { slot: 'SW', beds: 3, baths: 3, area: 178, label: 'Residence C', view: 'City view', aspect: 'South-west corner' },
  D:  { slot: 'SE', beds: 2, baths: 2, area: 164, label: 'Residence D', view: 'City & sunrise view', aspect: 'South-east corner' },
  SA: { slot: 'NW', beds: 3, baths: 4, area: 186, label: 'Sky Residence A', view: 'Panoramic mountain view', aspect: 'North-west corner' },
  SB: { slot: 'NE', beds: 3, baths: 3, area: 172, label: 'Sky Residence B', view: 'Panoramic mountain view', aspect: 'North-east corner' },
  SC: { slot: 'SW', beds: 3, baths: 4, area: 186, label: 'Sky Residence C', view: 'Panoramic city view', aspect: 'South-west corner' },
  SD: { slot: 'SE', beds: 3, baths: 3, area: 172, label: 'Sky Residence D', view: 'Panoramic city view', aspect: 'South-east corner' },
  PW: { slot: 'W', beds: 4, baths: 5, area: 372, label: 'Penthouse West', view: '360° sunset & mountain view', aspect: 'Full west wing' },
  PE: { slot: 'E', beds: 4, baths: 5, area: 372, label: 'Penthouse East', view: '360° sunrise & city view', aspect: 'Full east wing' },
};

export function floorKind(floor) {
  if (floor >= 37) return 'penthouse';
  if (floor >= 31) return 'sky';
  return 'typical';
}

export function floorTypes(floor) {
  const k = floorKind(floor);
  if (k === 'penthouse') return ['PW', 'PE'];
  if (k === 'sky') return ['SA', 'SB', 'SC', 'SD'];
  return ['A', 'B', 'C', 'D'];
}

// Placeholder availability: deterministic so every screen shows the same thing.
// Replace with real sales data by filling STATUS_OVERRIDES, e.g. { 'A-24-B': 'sold' }.
export const STATUS_OVERRIDES = {};

function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
  return ((h >>> 0) % 10000) / 10000;
}

export function unitsOn(towerId, floor) {
  return floorTypes(floor).map((type) => {
    const id = `${towerId}-${floor}-${type.replace('S', '').replace('P', '')}`;
    const r = hash(id);
    const soldBias = 0.18 + (floor / FLOORS) * 0.22; // higher floors sell first
    let status = r < soldBias ? 'sold' : r < soldBias + 0.14 ? 'reserved' : 'available';
    if (STATUS_OVERRIDES[id]) status = STATUS_OVERRIDES[id];
    const t = TYPES[type];
    return { id, code: `${floor}${type.slice(-1)}`, type, ...t, status, tower: towerId, floor };
  });
}

export const FEATURES = {
  typical: ['Floor-to-ceiling glazing', 'Private terrace', 'Fitted Italian kitchen', 'Walk-in wardrobe', 'Smart-home ready'],
  sky: ['Sky-level panoramic glazing', 'Extended wrap terrace', 'Premium stone finishes', 'Integrated appliances', 'Sky lounge access'],
  penthouse: ['Private lift lobby', 'Dual-aspect living', 'Wraparound terraces', 'Chef’s kitchen & pantry', 'Rooftop pool access'],
};

export const STATUS_LABEL = { available: 'Available', reserved: 'Reserved', sold: 'Sold' };
