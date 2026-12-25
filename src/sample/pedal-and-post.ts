/**
 * Pedal & Post: a fictional bicycle workshop and mail-order shop. Edit this
 * file to change the sample data everywhere: try mode, the landing page, and
 * "Load the sample data" in a new workspace. `simulate.ts` turns it into 90
 * days of movements, orders and counts.
 */

export const shop = {
  name: 'Pedal & Post',
  currency: 'USD',
  people: ['Maren Holt', 'Idris Vale', 'Tove Lindqvist', 'Sam Okoro']
};

type SampleSupplier = { name: string; email: string; phone: string; leadDays: number; note: string };

export const suppliers = {
  northgate: { name: 'Northgate Cycle Parts', email: 'orders@northgate.example', phone: '555-0110', leadDays: 5, note: 'Free freight above $400.' },
  halden: { name: 'Halden Drivetrain', email: 'trade@halden.example', phone: '555-0121', leadDays: 9, note: 'Orders before noon ship the same day.' },
  brightwater: { name: 'Brightwater Rubber', email: 'desk@brightwater.example', phone: '555-0134', leadDays: 7, note: 'Tubes and tires in full cartons.' },
  fennel: { name: 'Fennel & Rook Tools', email: 'sales@fennelrook.example', phone: '555-0147', leadDays: 12, note: '' },
  copperline: { name: 'Copperline Cables', email: 'hello@copperline.example', phone: '555-0158', leadDays: 4, note: 'Housing is cut to order, by the meter.' },
  marlowe: { name: 'Marlowe Bicycle Works', email: 'dealers@marlowe.example', phone: '555-0169', leadDays: 21, note: 'Bikes arrive boxed and part-built.' }
} satisfies Record<string, SampleSupplier>;

type SampleBin = [code: string, name: string, x: number, y: number, width: number, height: number];
type SampleLocation = {
  name: string; planWidth: number; planHeight: number;
  fixtures: { kind: 'wall' | 'bench' | 'door'; label: string; x: number; y: number; width: number; height: number }[];
  bins: SampleBin[];
};

/** Positions are in half-meter squares from the top left corner of the plan. */
export const locations: SampleLocation[] = [
  {
    name: 'Workshop', planWidth: 24, planHeight: 14,
    fixtures: [
      { kind: 'bench', label: 'Repair bench', x: 1, y: 11, width: 8, height: 2 },
      { kind: 'door', label: 'Shop door', x: 21, y: 14, width: 2, height: 0 },
      { kind: 'door', label: 'Yard', x: 0, y: 9, width: 0, height: 2 }
    ],
    bins: [
      ['A1', 'Tubes, road', 1, 1, 4, 2], ['A2', 'Chains', 5, 1, 4, 2], ['A3', 'Tubes, mountain', 9, 1, 4, 2], ['A4', 'Tires, road', 13, 1, 4, 2], ['A5', 'Tires, mountain', 17, 1, 4, 2],
      ['B1', 'Cassettes', 1, 5, 4, 2], ['B2', 'Chainrings', 5, 5, 4, 2], ['B3', 'Counter overflow', 9, 5, 4, 2],
      ['B4', 'Derailleurs', 1, 7, 4, 2], ['B5', 'Pedals', 5, 7, 4, 2], ['B6', 'Bearings', 9, 7, 4, 2],
      ['C1', 'Brake pads', 21, 4, 2, 2], ['C2', 'Rotors', 21, 6, 2, 2], ['C3', 'Cables', 21, 8, 2, 2], ['C4', 'Housing', 21, 10, 2, 2],
      ['D1', 'Hand tools', 15, 5, 2, 2], ['D2', 'Workshop tools', 17, 5, 2, 2], ['D3', 'Pumps', 15, 7, 4, 2],
      ['W1', 'Bolts', 10, 11, 2, 2], ['W2', 'Lubricants', 12, 11, 2, 2],
      ['F1', 'Floor stand, city', 15, 11, 3, 2], ['F2', 'Floor stand, road', 18, 11, 3, 2]
    ]
  },
  {
    name: 'Annex', planWidth: 24, planHeight: 12,
    fixtures: [
      { kind: 'bench', label: 'Packing table', x: 1, y: 10, width: 6, height: 1 },
      { kind: 'door', label: 'Loading door', x: 9, y: 12, width: 4, height: 0 }
    ],
    bins: [
      ['M1', 'Reserve, tubes', 1, 1, 5, 2], ['M2', 'Reserve, tires', 6, 1, 5, 2], ['M3', 'Reserve, drivetrain', 11, 1, 5, 2], ['M4', 'Reserve, brakes', 16, 1, 5, 2],
      ['N1', 'Saddles', 1, 5, 4, 2], ['N2', 'Grips and tape', 5, 5, 4, 2], ['N3', 'Bars and stems', 9, 5, 4, 2],
      ['N4', 'Wheels and rims', 1, 7, 4, 2], ['N5', 'Lights', 5, 7, 4, 2], ['N6', 'Bags and racks', 9, 7, 4, 2],
      ['P1', 'Mailers', 21, 1, 2, 2], ['P2', 'Boxes', 21, 3, 2, 2], ['P3', 'Bottles', 21, 5, 2, 2],
      ['R1', 'Boxed bikes, city', 14, 5, 2, 4], ['R2', 'Boxed bikes, road', 16, 5, 2, 4], ['R3', 'Boxed bikes, kids', 18, 5, 2, 4]
    ]
  }
];

/** SKU, name, home bin, unit cost in dollars, minimum, used per week, order multiple, unit. */
type SampleItem = [sku: string, name: string, bin: string, cost: number, min: number, perWeek: number, pack?: number, unit?: 'pcs' | 'pair' | 'set' | 'box' | 'm' | 'kg' | 'L', drawing?: string];

export const families: { category: string; drawing: string; supplier: keyof typeof suppliers; items: SampleItem[] }[] = [
  { category: 'Tubes', drawing: 'tube', supplier: 'brightwater', items: [
    ['TUBE-700', 'Inner tube 700 × 25–32, 48 mm valve', 'A1', 3.4, 30, 12, 25],
    ['TUBE-700-L', 'Inner tube 700 × 25–32, 60 mm valve', 'A1', 3.8, 15, 5, 25],
    ['TUBE-700-S', 'Inner tube 700 × 18–23, 48 mm valve', 'A1', 3.4, 10, 3, 25],
    ['TUBE-700-W', 'Inner tube 700 × 35–43, 48 mm valve', 'A1', 3.9, 15, 5, 25],
    ['TUBE-700-TPU', 'Lightweight tube 700 × 25–32, TPU', 'A1', 11.5, 6, 2, 10],
    ['TUBE-650', 'Inner tube 650B × 40–50', 'A1', 4.1, 8, 2, 10],
    ['TUBE-29', 'Inner tube 29 × 2.0–2.4', 'A3', 4.4, 15, 5, 25],
    ['TUBE-275', 'Inner tube 27.5 × 2.0–2.4', 'A3', 4.3, 12, 4, 25],
    ['TUBE-26', 'Inner tube 26 × 1.75–2.2', 'A3', 3.6, 12, 4, 25],
    ['TUBE-24', 'Inner tube 24 × 1.75–2.1', 'A3', 3.5, 6, 2, 10],
    ['TUBE-20', 'Inner tube 20 × 1.75–2.1', 'A3', 3.3, 8, 3, 10],
    ['TUBE-16', 'Inner tube 16 × 1.75', 'A3', 3.2, 6, 2, 10],
    ['TUBE-12', 'Inner tube 12 × 1.75, bent valve', 'A3', 3.2, 4, 1, 10],
    ['PATCH-KIT', 'Patch kit, 8 patches and glue', 'A3', 1.9, 20, 7, 24, 'pcs', 'box'],
    ['SEALANT-250', 'Tubeless sealant, 250 ml', 'A3', 7.2, 8, 3, 12, 'pcs', 'bottle'],
    ['VALVE-TL-44', 'Tubeless valves, 44 mm', 'A3', 6.5, 6, 2, 10, 'pair', 'bolt'],
    ['RIMTAPE-25', 'Tubeless rim tape, 25 mm', 'A3', 0.42, 20, 6, 50, 'm', 'tape']
  ] },
  { category: 'Tires', drawing: 'tire', supplier: 'brightwater', items: [
    ['TIRE-700-25', 'Road tire 700 × 25, folding', 'A4', 21, 8, 3, 5],
    ['TIRE-700-28', 'Road tire 700 × 28, folding', 'A4', 22, 10, 4, 5],
    ['TIRE-700-32', 'All-road tire 700 × 32, folding', 'A4', 24, 8, 3, 5],
    ['TIRE-700-28P', 'City tire 700 × 28, puncture guard', 'A4', 17.5, 8, 3, 5],
    ['TIRE-700-35', 'City tire 700 × 35, reflective', 'A4', 16.8, 10, 4, 5],
    ['TIRE-700-40', 'Gravel tire 700 × 40, tubeless', 'A4', 29, 6, 2, 5],
    ['TIRE-700-45', 'Gravel tire 700 × 45, tubeless', 'A4', 31, 6, 1.5, 5],
    ['TIRE-650-47', 'Gravel tire 650B × 47, tubeless', 'A4', 30, 4, 1, 5],
    ['TIRE-29-22', 'Trail tire 29 × 2.2', 'A5', 27, 6, 2, 5],
    ['TIRE-29-24', 'Trail tire 29 × 2.4, tubeless', 'A5', 36, 6, 2, 5],
    ['TIRE-275-23', 'Trail tire 27.5 × 2.3', 'A5', 28, 4, 1, 5],
    ['TIRE-26-20', 'Mountain tire 26 × 2.0', 'A5', 18, 4, 1, 5],
    ['TIRE-20-19', 'Kids tire 20 × 1.95', 'A5', 9.5, 4, 1.5, 5],
    ['TIRE-16-17', 'Kids tire 16 × 1.75', 'A5', 8.4, 4, 1, 5],
    ['TIRE-CARGO', 'Cargo tire 20 × 2.15, reinforced', 'A5', 26, 4, 1, 5]
  ] },
  { category: 'Chains', drawing: 'chain', supplier: 'halden', items: [
    ['CHAIN-11', 'Chain, 11-speed, 118 links', 'A2', 19.5, 15, 7, 10],
    ['CHAIN-12', 'Chain, 12-speed, 126 links', 'A2', 28, 8, 3, 10],
    ['CHAIN-10', 'Chain, 10-speed, 116 links', 'A2', 16.5, 8, 3, 10],
    ['CHAIN-9', 'Chain, 9-speed, 116 links', 'A2', 13.8, 8, 3, 10],
    ['CHAIN-8', 'Chain, 6 to 8-speed, 116 links', 'A2', 9.9, 12, 5, 10],
    ['CHAIN-1', 'Chain, single speed, 112 links', 'A2', 8.6, 6, 2, 10],
    ['CHAIN-1W', 'Chain, single speed, 3/16 wide', 'A2', 9.8, 4, 1, 5],
    ['CHAIN-11E', 'Chain, 11-speed, e-bike, 136 links', 'A2', 31, 4, 1.5, 5],
    ['LINK-11', 'Quick link, 11-speed', 'A2', 3.1, 12, 5, 20, 'pair', 'link'],
    ['LINK-12', 'Quick link, 12-speed', 'A2', 3.9, 8, 3, 20, 'pair', 'link'],
    ['LINK-10', 'Quick link, 10-speed', 'A2', 2.9, 8, 2, 20, 'pair', 'link'],
    ['LINK-9', 'Quick link, 9-speed', 'A2', 2.6, 8, 2, 20, 'pair', 'link'],
    ['LINK-8', 'Quick link, 6 to 8-speed', 'A2', 2.2, 10, 4, 20, 'pair', 'link']
  ] },
  { category: 'Drivetrain', drawing: 'cassette', supplier: 'halden', items: [
    ['CASS-11-28', 'Cassette 11-speed, 11–28', 'B1', 42, 4, 1.5, 2],
    ['CASS-11-32', 'Cassette 11-speed, 11–32', 'B1', 44, 4, 2, 2],
    ['CASS-11-34', 'Cassette 11-speed, 11–34', 'B1', 46, 4, 1.5, 2],
    ['CASS-12-34', 'Cassette 12-speed, 11–34', 'B1', 68, 3, 1, 2],
    ['CASS-12-51', 'Cassette 12-speed, 10–51', 'B1', 84, 3, 1, 2],
    ['CASS-10-36', 'Cassette 10-speed, 11–36', 'B1', 33, 3, 1, 2],
    ['CASS-9-32', 'Cassette 9-speed, 11–32', 'B1', 24, 4, 1.5, 2],
    ['CASS-8-32', 'Cassette 8-speed, 11–32', 'B1', 17, 5, 2, 2],
    ['FREE-7-28', 'Freewheel 7-speed, 14–28', 'B1', 11, 4, 1, 2],
    ['COG-16', 'Single cog, 16 teeth', 'B1', 8.5, 3, 0.7, 2, 'pcs', 'chainring'],
    ['COG-18', 'Single cog, 18 teeth', 'B1', 8.5, 3, 0.5, 2, 'pcs', 'chainring'],
    ['LOCKRING-11', 'Cassette lockring, 11-tooth', 'B1', 4.2, 5, 1, 10, 'pcs', 'washer'],
    ['SPACER-185', 'Cassette spacer, 1.85 mm', 'B1', 1.1, 10, 1.5, 20, 'pcs', 'washer'],
    ['RING-50', 'Chainring 50 teeth, 110 mm', 'B2', 31, 3, 0.8, 2, 'pcs', 'chainring'],
    ['RING-34', 'Chainring 34 teeth, 110 mm', 'B2', 18, 3, 0.8, 2, 'pcs', 'chainring'],
    ['RING-52', 'Chainring 52 teeth, 110 mm', 'B2', 34, 2, 0.5, 2, 'pcs', 'chainring'],
    ['RING-36', 'Chainring 36 teeth, 110 mm', 'B2', 19, 2, 0.5, 2, 'pcs', 'chainring'],
    ['RING-42', 'Narrow-wide chainring 42 teeth', 'B2', 36, 2, 0.6, 2, 'pcs', 'chainring'],
    ['RING-32', 'Narrow-wide chainring 32 teeth', 'B2', 32, 3, 0.7, 2, 'pcs', 'chainring'],
    ['CRANK-170', 'Crankset 50/34, 170 mm', 'B2', 96, 2, 0.4, 1, 'pcs', 'crank'],
    ['CRANK-175', 'Crankset 50/34, 175 mm', 'B2', 96, 2, 0.4, 1, 'pcs', 'crank'],
    ['CRANK-KID', 'Kids crankset, 127 mm', 'B2', 22, 2, 0.3, 1, 'pcs', 'crank'],
    ['RD-11', 'Rear derailleur, 11-speed, medium cage', 'B4', 58, 3, 0.9, 1, 'pcs', 'derailleur'],
    ['RD-10', 'Rear derailleur, 10-speed, long cage', 'B4', 46, 2, 0.6, 1, 'pcs', 'derailleur'],
    ['RD-8', 'Rear derailleur, 8-speed', 'B4', 22, 3, 1, 1, 'pcs', 'derailleur'],
    ['FD-2X', 'Front derailleur, double, clamp', 'B4', 27, 2, 0.5, 1, 'pcs', 'derailleur'],
    ['HANGER-01', 'Derailleur hanger, type 01', 'B4', 9.5, 4, 1, 5, 'pcs', 'hanger'],
    ['HANGER-14', 'Derailleur hanger, type 14', 'B4', 9.5, 4, 1, 5, 'pcs', 'hanger'],
    ['HANGER-22', 'Derailleur hanger, type 22', 'B4', 11, 3, 0.7, 5, 'pcs', 'hanger'],
    ['JOCKEY-11', 'Jockey wheels, 11-tooth', 'B4', 7.8, 5, 1.5, 5, 'pair', 'chainring']
  ] },
  { category: 'Brakes', drawing: 'brakepad', supplier: 'northgate', items: [
    ['PAD-D1', 'Disc brake pads, resin, type D1', 'C1', 7.4, 16, 7, 20, 'pair'],
    ['PAD-D1M', 'Disc brake pads, metal, type D1', 'C1', 9.8, 10, 3, 10, 'pair'],
    ['PAD-D2', 'Disc brake pads, resin, type D2', 'C1', 7.4, 12, 4, 10, 'pair'],
    ['PAD-D2M', 'Disc brake pads, metal, type D2', 'C1', 9.8, 8, 2, 10, 'pair'],
    ['PAD-D3', 'Disc brake pads, four-piston, type D3', 'C1', 12.5, 6, 2, 10, 'pair'],
    ['PAD-ROAD', 'Rim brake pads, road cartridge', 'C1', 5.6, 12, 4, 20, 'pair'],
    ['PAD-ROAD-I', 'Rim brake inserts, road', 'C1', 3.2, 12, 4, 20, 'pair'],
    ['PAD-V', 'V-brake pads, 70 mm', 'C1', 4.1, 14, 5, 20, 'pair'],
    ['PAD-CANTI', 'Cantilever pads, threaded', 'C1', 4.8, 6, 1, 10, 'pair'],
    ['ROTOR-160', 'Disc rotor 160 mm, six-bolt', 'C2', 14, 6, 2, 5, 'pcs', 'rotor'],
    ['ROTOR-160C', 'Disc rotor 160 mm, center-lock', 'C2', 19, 6, 2, 5, 'pcs', 'rotor'],
    ['ROTOR-140C', 'Disc rotor 140 mm, center-lock', 'C2', 18, 4, 1, 5, 'pcs', 'rotor'],
    ['ROTOR-180', 'Disc rotor 180 mm, six-bolt', 'C2', 17, 4, 1.2, 5, 'pcs', 'rotor'],
    ['ROTOR-203', 'Disc rotor 203 mm, six-bolt', 'C2', 21, 3, 0.6, 5, 'pcs', 'rotor'],
    ['BOLT-ROTOR', 'Rotor bolts, T25', 'C2', 3.4, 6, 1.5, 10, 'set', 'bolt'],
    ['CALIPER-R', 'Rim caliper, 49 mm reach', 'C2', 27, 3, 0.5, 2, 'pcs', 'caliper'],
    ['CALIPER-D', 'Mechanical disc caliper', 'C2', 34, 3, 0.6, 2, 'pcs', 'caliper'],
    ['LEVER-V', 'V-brake levers', 'C2', 14, 4, 1, 5, 'pair', 'lever'],
    ['BLEED-KIT', 'Mineral oil bleed kit', 'C2', 18, 2, 0.4, 2, 'pcs', 'bottle'],
    ['OIL-MIN', 'Mineral brake oil', 'C2', 16, 1.5, 0.45, 1, 'L', 'bottle']
  ] },
  { category: 'Cables', drawing: 'cable', supplier: 'copperline', items: [
    ['CABLE-BR', 'Brake cable, road, stainless, 1.7 m', 'C3', 1.6, 20, 7, 50],
    ['CABLE-BM', 'Brake cable, mountain, stainless, 2 m', 'C3', 1.7, 20, 6, 50],
    ['CABLE-G', 'Gear cable, stainless, 2.1 m', 'C3', 1.4, 30, 11, 50],
    ['CABLE-GP', 'Gear cable, coated, 2.1 m', 'C3', 4.2, 10, 2.5, 25],
    ['CABLE-T', 'Gear cable, tandem, 3 m', 'C3', 2.4, 4, 0.6, 10],
    ['CABLE-DROP', 'Dropper post cable, 2 m', 'C3', 2.2, 5, 1, 10],
    ['HOUSING-B', 'Brake housing, 5 mm, black', 'C4', 1.15, 25, 8.5, 25, 'm', 'housing'],
    ['HOUSING-G', 'Gear housing, 4 mm, black', 'C4', 1.2, 30, 11.25, 25, 'm', 'housing'],
    ['HOUSING-GW', 'Gear housing, 4 mm, white', 'C4', 1.2, 10, 1.5, 25, 'm', 'housing'],
    ['HOSE-HYD', 'Hydraulic brake hose, 5 mm', 'C4', 3.6, 10, 2.4, 10, 'm', 'housing'],
    ['LINER-18', 'Cable liner, 1.8 mm', 'C4', 0.5, 5, 0.9, 10, 'm', 'housing'],
    ['FERRULE-4', 'Ferrules, 4 mm, pack of 10', 'C3', 1.2, 12, 4, 20, 'pcs', 'washer'],
    ['FERRULE-5', 'Ferrules, 5 mm, pack of 10', 'C3', 1.2, 10, 3, 20, 'pcs', 'washer'],
    ['CRIMP-END', 'Cable end crimps, pack of 50', 'C3', 2.8, 6, 1.5, 10, 'pcs', 'washer'],
    ['NOODLE-90', 'V-brake noodle, 90 degrees', 'C3', 1.1, 8, 1.5, 10, 'pcs', 'cable'],
    ['OLIVE-HYD', 'Hose olive and insert', 'C4', 1.4, 12, 2.5, 20, 'set', 'bolt']
  ] },
  { category: 'Pedals', drawing: 'pedal', supplier: 'northgate', items: [
    ['PEDAL-CITY', 'City pedals, rubber top', 'B5', 14, 5, 2, 5, 'pair'],
    ['PEDAL-FLAT', 'Flat pedals, alloy, pinned', 'B5', 32, 4, 1.2, 5, 'pair'],
    ['PEDAL-NYL', 'Flat pedals, nylon', 'B5', 19, 5, 1.5, 5, 'pair'],
    ['PEDAL-CLIP', 'Clipless pedals, two-bolt', 'B5', 38, 4, 1, 5, 'pair'],
    ['PEDAL-ROAD', 'Clipless pedals, three-bolt', 'B5', 44, 3, 0.7, 5, 'pair'],
    ['PEDAL-KID', 'Kids pedals, 1/2 inch', 'B5', 7.5, 4, 1, 5, 'pair'],
    ['CLEAT-2B', 'Cleats, two-bolt, 4 degrees', 'B5', 11, 6, 2, 10, 'set', 'washer'],
    ['CLEAT-3B', 'Cleats, three-bolt, 6 degrees', 'B5', 13, 6, 2, 10, 'set', 'washer'],
    ['STRAP-TOE', 'Toe straps, leather', 'B5', 12, 2, 0.3, 5, 'pair', 'strap'],
    ['WASHER-PED', 'Pedal washers', 'B5', 0.6, 20, 3, 50, 'pair', 'washer']
  ] },
  { category: 'Bearings', drawing: 'bearing', supplier: 'northgate', items: [
    ['BB-68-110', 'Bottom bracket, square taper, 68 × 110', 'B6', 16, 4, 1, 5],
    ['BB-68-118', 'Bottom bracket, square taper, 68 × 118', 'B6', 16, 3, 0.7, 5],
    ['BB-EXT', 'Bottom bracket, external cup, threaded', 'B6', 22, 5, 1.5, 5],
    ['BB-PF', 'Bottom bracket, press fit, 86.5 mm', 'B6', 28, 4, 1, 5],
    ['BEAR-6902', 'Cartridge bearing 6902, sealed', 'B6', 3.9, 12, 3, 10],
    ['BEAR-6001', 'Cartridge bearing 6001, sealed', 'B6', 3.2, 10, 2, 10],
    ['BEAR-608', 'Cartridge bearing 608, sealed', 'B6', 1.8, 12, 2, 10],
    ['HEADSET-T', 'Headset, 1-1/8 inch, threadless', 'B6', 19, 3, 0.8, 5],
    ['HEADSET-TP', 'Headset, tapered, internal', 'B6', 26, 3, 0.6, 5],
    ['BALL-14', 'Steel balls, 1/4 inch, pack of 50', 'B6', 2.9, 6, 1, 10, 'pcs', 'bearing'],
    ['CONE-F', 'Front hub cone, M9', 'B6', 2.4, 6, 1, 10, 'pcs', 'washer'],
    ['CONE-R', 'Rear hub cone, M10', 'B6', 2.6, 6, 1, 10, 'pcs', 'washer']
  ] },
  { category: 'Tools', drawing: 'hexkey', supplier: 'fennel', items: [
    ['HEX-SET', 'Hex key set, 1.5 to 10 mm', 'D1', 17, 4, 1.2, 5, 'set'],
    ['HEX-5', 'Hex key, 5 mm, long arm', 'D1', 3.6, 5, 1, 10],
    ['TORX-25', 'Torx key T25, handled', 'D1', 5.2, 4, 0.8, 5],
    ['MULTI-12', 'Multi-tool, 12 functions', 'D1', 15.5, 8, 3, 10, 'pcs', 'multitool'],
    ['MULTI-20', 'Multi-tool, 20 functions, chain tool', 'D1', 24, 5, 1.5, 10, 'pcs', 'multitool'],
    ['LEVER-TIRE', 'Tire levers, set of 3', 'D1', 2.4, 20, 7, 25, 'set', 'tirelever'],
    ['SPOKE-KEY', 'Spoke key, 3.2 mm', 'D1', 4.6, 5, 1, 5, 'pcs', 'spanner'],
    ['CHAIN-TOOL', 'Chain breaker, workshop grade', 'D2', 28, 2, 0.3, 2, 'pcs', 'chaintool'],
    ['CHAIN-WEAR', 'Chain wear gauge', 'D2', 8.5, 4, 1, 5, 'pcs', 'gauge'],
    ['CASS-TOOL', 'Cassette lockring tool', 'D2', 7.8, 3, 0.4, 5, 'pcs', 'washer'],
    ['WHIP-11', 'Chain whip, 11-speed', 'D2', 16, 2, 0.3, 2, 'pcs', 'spanner'],
    ['BB-TOOL', 'Bottom bracket tool, external', 'D2', 14, 2, 0.3, 2, 'pcs', 'spanner'],
    ['PED-WRENCH', 'Pedal wrench, 15 mm', 'D2', 19, 3, 0.5, 2, 'pcs', 'spanner'],
    ['TORQUE-5', 'Torque wrench, 2 to 14 Nm', 'D2', 52, 2, 0.3, 1, 'pcs', 'spanner'],
    ['CABLE-CUT', 'Cable and housing cutter', 'D2', 26, 2, 0.4, 2, 'pcs', 'cutter'],
    ['TRUE-GAUGE', 'Wheel dishing gauge', 'D2', 34, 1, 0.1, 1, 'pcs', 'gauge'],
    ['STAND-HOME', 'Repair stand, folding', 'D2', 88, 2, 0.4, 1, 'pcs', 'stand'],
    ['PUMP', 'Floor pump, steel, with gauge', 'D3', 29, 6, 2, 4, 'pcs', 'pump'],
    ['MINI-ALU', 'Mini pump, alloy, frame mount', 'D3', 17, 6, 2, 5, 'pcs', 'minipump'],
    ['MINI-HV', 'Mini pump, high volume', 'D3', 21, 4, 1, 5, 'pcs', 'minipump'],
    ['CO2-16', 'CO₂ cartridge, 16 g, threaded', 'D3', 2.1, 25, 8, 30, 'pcs', 'cartridge'],
    ['CO2-HEAD', 'CO₂ inflator head', 'D3', 9.4, 5, 1.2, 5, 'pcs', 'cartridge'],
    ['PUMP-HEAD', 'Replacement pump head, twin valve', 'D3', 8.2, 3, 0.4, 5, 'pcs', 'cartridge'],
    ['GAUGE-DIG', 'Digital tire gauge', 'D3', 23, 2, 0.4, 2, 'pcs', 'gauge']
  ] },
  { category: 'Bolts', drawing: 'bolt', supplier: 'northgate', items: [
    ['BOLT-M5-10', 'Bolt M5 × 10, stainless', 'W1', 0.18, 60, 16, 100],
    ['BOLT-M5-16', 'Bolt M5 × 16, stainless', 'W1', 0.2, 60, 14, 100],
    ['BOLT-M5-20', 'Bolt M5 × 20, stainless', 'W1', 0.22, 40, 9, 100],
    ['BOLT-M6-16', 'Bolt M6 × 16, stainless', 'W1', 0.26, 40, 8, 100],
    ['BOLT-M6-20', 'Bolt M6 × 20, stainless', 'W1', 0.28, 40, 7, 100],
    ['BOLT-BOTTLE', 'Bottle cage bolts', 'W1', 0.9, 15, 4, 50, 'pair'],
    ['BOLT-RING', 'Chainring bolts, set of 5', 'W1', 6.2, 5, 1, 10, 'set'],
    ['BOLT-CRANK', 'Crank bolt, M8', 'W1', 1.6, 8, 1.5, 20],
    ['NUT-M5', 'Lock nut M5, stainless', 'W1', 0.09, 60, 12, 100, 'pcs', 'washer'],
    ['WASHER-M5', 'Washer M5, stainless', 'W1', 0.04, 100, 22, 200, 'pcs', 'washer'],
    ['WASHER-M6', 'Washer M6, stainless', 'W1', 0.05, 80, 14, 200, 'pcs', 'washer'],
    ['AXLE-QR', 'Quick release skewers', 'W1', 9.2, 5, 1.2, 5, 'pair'],
    ['AXLE-12', 'Thru axle, 12 × 142', 'W1', 19, 3, 0.5, 2],
    ['SEATCLAMP-31', 'Seat clamp, 31.8 mm', 'W1', 6.4, 4, 0.8, 5, 'pcs', 'washer']
  ] },
  { category: 'Care', drawing: 'bottle', supplier: 'fennel', items: [
    ['LUBE-WET', 'Chain lube, wet, 120 ml', 'W2', 5.4, 10, 4, 12],
    ['LUBE-DRY', 'Chain lube, dry, 120 ml', 'W2', 5.4, 12, 5, 12],
    ['LUBE-WAX', 'Chain wax, drip-on, 120 ml', 'W2', 9.6, 6, 2, 12],
    ['DEGREASER', 'Degreaser, workshop can', 'W2', 6.8, 5, 1.75, 5, 'L'],
    ['GREASE', 'Assembly grease, tub', 'W2', 14, 1.5, 0.45, 1, 'kg', 'tub'],
    ['PASTE-CARBON', 'Carbon grip paste, 50 g', 'W2', 6.2, 3, 0.7, 6, 'pcs', 'tub'],
    ['THREADLOCK', 'Threadlocker, medium, 10 ml', 'W2', 5.9, 4, 0.8, 6],
    ['BIKE-WASH', 'Bike wash, 1 liter', 'W2', 7.4, 6, 2, 6],
    ['RAGS', 'Workshop rags, box', 'W2', 11, 3, 0.8, 4, 'box', 'box'],
    ['BRUSH-SET', 'Cleaning brush set', 'W2', 12, 3, 0.7, 5, 'set', 'brush'],
    ['GLOVES-N', 'Nitrile gloves, box of 100', 'W2', 9.8, 4, 1, 10, 'box', 'box']
  ] },
  { category: 'Saddles', drawing: 'saddle', supplier: 'northgate', items: [
    ['SADDLE-CITY', 'City saddle, gel', 'N1', 24, 4, 1.2, 4],
    ['SADDLE-ROAD', 'Road saddle, 143 mm', 'N1', 39, 3, 0.8, 4],
    ['SADDLE-ROADW', 'Road saddle, 155 mm', 'N1', 39, 3, 0.8, 4],
    ['SADDLE-MTB', 'Trail saddle, 145 mm', 'N1', 36, 3, 0.6, 4],
    ['SADDLE-LEA', 'Leather saddle, sprung', 'N1', 74, 2, 0.4, 2],
    ['SADDLE-KID', 'Kids saddle', 'N1', 13, 3, 0.6, 4],
    ['POST-272', 'Seatpost 27.2 × 350', 'N1', 22, 4, 0.9, 4, 'pcs', 'seatpost'],
    ['POST-309', 'Seatpost 30.9 × 400', 'N1', 24, 3, 0.6, 4, 'pcs', 'seatpost'],
    ['POST-316', 'Seatpost 31.6 × 400', 'N1', 24, 3, 0.6, 4, 'pcs', 'seatpost'],
    ['COVER-RAIN', 'Saddle rain cover', 'N1', 3.2, 8, 2, 10]
  ] },
  { category: 'Grips and tape', drawing: 'grip', supplier: 'northgate', items: [
    ['TAPE-BLK', 'Handlebar tape, black, 2.5 mm', 'N2', 11, 10, 4, 10, 'set', 'tape'],
    ['TAPE-WHT', 'Handlebar tape, white, 2.5 mm', 'N2', 11, 4, 1, 5, 'set', 'tape'],
    ['TAPE-CORK', 'Handlebar tape, cork', 'N2', 13, 5, 1.5, 5, 'set', 'tape'],
    ['TAPE-3MM', 'Handlebar tape, 3.2 mm, gravel', 'N2', 16, 5, 1.5, 5, 'set', 'tape'],
    ['GRIP-LOCK', 'Lock-on grips, 135 mm', 'N2', 14, 6, 2, 10, 'pair'],
    ['GRIP-ERGO', 'Ergonomic grips, wide', 'N2', 19, 5, 1.5, 5, 'pair'],
    ['GRIP-KID', 'Kids grips, 90 mm', 'N2', 5.5, 4, 1, 5, 'pair'],
    ['PLUG-BAR', 'Bar end plugs', 'N2', 1.8, 10, 2, 20, 'pair', 'washer'],
    ['BELL-BRASS', 'Bell, brass', 'N2', 9.5, 6, 2, 10, 'pcs', 'bell'],
    ['BELL-MINI', 'Bell, compact', 'N2', 5.2, 8, 2.5, 10, 'pcs', 'bell'],
    ['MIRROR-L', 'Handlebar mirror, left', 'N2', 11, 3, 0.7, 5, 'pcs', 'gauge']
  ] },
  { category: 'Bars and stems', drawing: 'stem', supplier: 'northgate', items: [
    ['STEM-80', 'Stem 31.8, 80 mm', 'N3', 23, 3, 0.6, 2],
    ['STEM-90', 'Stem 31.8, 90 mm', 'N3', 23, 3, 0.8, 2],
    ['STEM-100', 'Stem 31.8, 100 mm', 'N3', 23, 3, 0.8, 2],
    ['STEM-QUILL', 'Quill stem, 1 inch', 'N3', 27, 2, 0.3, 2],
    ['SPACER-KIT', 'Headset spacers, 1-1/8 inch', 'N3', 4.4, 6, 1.2, 10, 'set', 'washer'],
    ['BAR-DROP-42', 'Drop bar, 42 cm', 'N3', 34, 2, 0.5, 2, 'pcs', 'dropbar'],
    ['BAR-DROP-44', 'Drop bar, 44 cm', 'N3', 34, 2, 0.5, 2, 'pcs', 'dropbar'],
    ['BAR-RISER', 'Riser bar, 760 mm', 'N3', 31, 2, 0.4, 2, 'pcs', 'flatbar'],
    ['BAR-CITY', 'City bar, swept, 600 mm', 'N3', 26, 2, 0.5, 2, 'pcs', 'flatbar']
  ] },
  { category: 'Wheels', drawing: 'wheel', supplier: 'marlowe', items: [
    ['WHEEL-F-700', 'Front wheel 700C, disc', 'N4', 78, 2, 0.5, 1],
    ['WHEEL-R-700', 'Rear wheel 700C, disc, 11-speed', 'N4', 96, 3, 0.8, 1],
    ['WHEEL-R-RIM', 'Rear wheel 700C, rim brake', 'N4', 72, 2, 0.5, 1],
    ['WHEEL-26-R', 'Rear wheel 26 inch, freewheel', 'N4', 44, 2, 0.4, 1],
    ['RIM-700-32', 'Rim 700C, 32 holes', 'N4', 32, 2, 0.3, 2, 'pcs', 'rim'],
    ['SPOKE-284', 'Spoke 284 mm, butted', 'N4', 0.62, 60, 12, 100, 'pcs', 'spoke'],
    ['SPOKE-292', 'Spoke 292 mm, butted', 'N4', 0.62, 60, 14, 100, 'pcs', 'spoke'],
    ['SPOKE-260', 'Spoke 260 mm, plain', 'N4', 0.38, 40, 6, 100, 'pcs', 'spoke'],
    ['NIPPLE-12', 'Spoke nipple, brass, 12 mm', 'N4', 0.07, 100, 24, 200, 'pcs', 'bolt'],
    ['HUB-DYN', 'Dynamo hub, 32 holes', 'N4', 68, 1, 0.2, 1, 'pcs', 'hub']
  ] },
  { category: 'Lights', drawing: 'light', supplier: 'northgate', items: [
    ['LIGHT-F-400', 'Front light, 400 lumen, USB', 'N5', 27, 6, 2.5, 5],
    ['LIGHT-F-800', 'Front light, 800 lumen, USB', 'N5', 46, 4, 1.2, 5],
    ['LIGHT-R-50', 'Rear light, 50 lumen, USB', 'N5', 16, 8, 3, 10],
    ['LIGHT-SET', 'Commuter light set', 'N5', 34, 6, 2.5, 5, 'set'],
    ['LIGHT-DYN-F', 'Dynamo front light', 'N5', 39, 2, 0.4, 2],
    ['LIGHT-DYN-R', 'Dynamo rear light, rack mount', 'N5', 18, 2, 0.4, 2],
    ['REFLECT-SP', 'Spoke reflectors, pack of 36', 'N5', 6.4, 5, 1.2, 10, 'pcs', 'spoke'],
    ['BATT-2032', 'Coin cell 2032', 'N5', 0.7, 20, 5, 40, 'pcs', 'washer'],
    ['MOUNT-LIGHT', 'Light mount, 31.8 mm', 'N5', 5.8, 4, 0.8, 5, 'pcs', 'washer']
  ] },
  { category: 'Bags and racks', drawing: 'bag', supplier: 'northgate', items: [
    ['BAG-SADDLE', 'Saddle bag, 0.8 liter', 'N6', 17, 5, 1.5, 5],
    ['BAG-FRAME', 'Frame bag, 4 liter', 'N6', 33, 3, 0.7, 4],
    ['PANNIER-20', 'Pannier, 20 liter, roll top', 'N6', 46, 4, 1, 4],
    ['BASKET-F', 'Front basket, wire', 'N6', 24, 3, 0.8, 4, 'pcs', 'basket'],
    ['RACK-R', 'Rear rack, alloy, 25 kg', 'N6', 32, 4, 1, 4, 'pcs', 'rack'],
    ['LOCK-U', 'U-lock, 230 mm', 'N6', 31, 6, 2, 5, 'pcs', 'lock'],
    ['LOCK-FOLD', 'Folding lock, 85 cm', 'N6', 48, 4, 1.2, 5, 'pcs', 'lock'],
    ['LOCK-CABLE', 'Cable lock, 180 cm', 'N6', 14, 5, 1.2, 5, 'pcs', 'cable'],
    ['FENDER-700', 'Fenders 700C, 45 mm', 'N6', 27, 4, 1, 4, 'set', 'fender'],
    ['KICKSTAND', 'Kickstand, center mount', 'N6', 12, 4, 1, 5, 'pcs', 'stand']
  ] },
  { category: 'Bottles', drawing: 'bidon', supplier: 'northgate', items: [
    ['BOTTLE-600', 'Water bottle, 600 ml', 'P3', 4.2, 12, 4, 20],
    ['BOTTLE-750', 'Water bottle, 750 ml', 'P3', 4.6, 12, 4, 20],
    ['BOTTLE-INS', 'Insulated bottle, 500 ml', 'P3', 9.8, 5, 1.2, 10],
    ['CAGE-ALU', 'Bottle cage, alloy', 'P3', 5.4, 8, 2.5, 10],
    ['CAGE-SIDE', 'Bottle cage, side entry', 'P3', 8.6, 4, 1, 5]
  ] },
  { category: 'Packing', drawing: 'box', supplier: 'copperline', items: [
    ['MAILER-S', 'Padded mailer, small', 'P1', 0.28, 80, 26, 100, 'pcs', 'mailer'],
    ['MAILER-M', 'Padded mailer, medium', 'P1', 0.41, 60, 18, 100, 'pcs', 'mailer'],
    ['LABEL-4X6', 'Shipping labels, roll of 250', 'P1', 9.5, 4, 1, 6, 'pcs', 'tape'],
    ['TAPE-PACK', 'Packing tape, 66 m', 'P1', 2.3, 10, 3, 12, 'pcs', 'tape'],
    ['BOX-S', 'Carton, 25 × 18 × 10', 'P2', 0.55, 50, 14, 50],
    ['BOX-M', 'Carton, 35 × 25 × 15', 'P2', 0.88, 40, 11, 50],
    ['BOX-WHEEL', 'Wheel carton', 'P2', 4.8, 8, 1.8, 10],
    ['BOX-BIKE', 'Bike carton, 135 × 75 × 20', 'P2', 11, 5, 1, 5],
    ['WRAP-PAPER', 'Kraft wrap', 'P2', 0.21, 50, 17.5, 100, 'm', 'tape']
  ] },
  { category: 'Bikes', drawing: 'bike', supplier: 'marlowe', items: [
    ['BIKE-CITY-S', 'City bike “Letterbox”, small', 'F1', 420, 1, 0.3, 1],
    ['BIKE-CITY-M', 'City bike “Letterbox”, medium', 'F1', 420, 2, 0.6, 1],
    ['BIKE-CITY-L', 'City bike “Letterbox”, large', 'F1', 420, 2, 0.5, 1],
    ['BIKE-CARGO', 'Cargo bike “Parcel”', 'R1', 1480, 1, 0.15, 1],
    ['BIKE-FOLD', 'Folding bike “Stamp”', 'R1', 510, 2, 0.4, 1],
    ['BIKE-ROAD-54', 'Road bike “Courier”, 54 cm', 'F2', 890, 1, 0.3, 1],
    ['BIKE-ROAD-56', 'Road bike “Courier”, 56 cm', 'F2', 890, 2, 0.35, 1],
    ['BIKE-ROAD-58', 'Road bike “Courier”, 58 cm', 'F2', 890, 1, 0.2, 1],
    ['BIKE-GRAV-M', 'Gravel bike “Detour”, medium', 'R2', 1120, 2, 0.35, 1],
    ['BIKE-GRAV-L', 'Gravel bike “Detour”, large', 'R2', 1120, 1, 0.25, 1],
    ['BIKE-KID-16', 'Kids bike “Postcard”, 16 inch', 'R3', 165, 2, 0.5, 1],
    ['BIKE-KID-20', 'Kids bike “Postcard”, 20 inch', 'R3', 190, 2, 0.6, 1],
    ['BIKE-KID-24', 'Kids bike “Postcard”, 24 inch', 'R3', 215, 2, 0.4, 1]
  ] }
];

/** Photos in `public/photos/items/`, by SKU. Items without one show their drawing. */
export const photos: Record<string, string> = {
  'SADDLE-LEA': 'leather-saddle.webp',
  'BELL-BRASS': 'brass-bell.webp',
  'COG-16': 'single-cog.webp',
  'BIKE-ROAD-56': 'road-bike.webp',
  'GRIP-ERGO': 'leather-grip.webp'
};

/** Items that need action when the sample opens, and what is left of them. */
export const endsLow: Record<string, number> = {
  'PAD-D1': 6, 'TUBE-29': 9, 'CABLE-G': 11, 'LEVER-TIRE': 8, 'CHAIN-12': 3, 'TIRE-700-28': 4, 'HOUSING-G': 12.5, 'CO2-16': 14,
  'LUBE-DRY': 5, 'CASS-11-32': 1, 'GRIP-LOCK': 2, 'MAILER-M': 22, 'BIKE-CITY-M': 1, 'SPOKE-292': 34,
  'ROTOR-160C': 0, 'BB-EXT': 0, 'LOCK-U': 0
};

/** Items whose closing stock is fixed, so the examples in the app always work. */
export const endsAt: Record<string, number> = { 'CHAIN-11': 18, 'TUBE-700': 64, PUMP: 9 };
