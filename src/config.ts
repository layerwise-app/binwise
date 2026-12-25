/** Everything a template owner is likely to tune, in one file. */
export const limits = {
  itemsPerWorkspace: 10_000,
  membersPerWorkspace: 50,
  locationsPerWorkspace: 20,
  importRowsPerWorkspace: 5_000,
  binsPerWorkspace: 2_000,
  workspacesPerOwner: 10,
  /** Rows one bulk edit may touch. */
  bulkEditItems: 500,
  /** Lines on one purchase order. */
  orderLines: 200,
  photoBytes: 10 * 1024 * 1024,
  /** Longest photo side after the browser resizes it. */
  photoPixels: 1600,
  lowStockEmailsPerDay: 50,
  invitationsPerDay: 50
} as const;

export const invitationDays = 7;

export const reorder = {
  /** Days of movements the suggestion looks at. */
  historyDays: 90,
  /** Extra days of cover on top of the supplier's lead time. */
  coverDays: 14
} as const;

/** Units an item can be kept in: the words beside a number, and its decimals. */
export const units = {
  pcs: { label: 'pieces', one: 'pc', many: 'pcs', decimals: 0 },
  pair: { label: 'pairs', one: 'pair', many: 'pairs', decimals: 0 },
  set: { label: 'sets', one: 'set', many: 'sets', decimals: 0 },
  box: { label: 'boxes', one: 'box', many: 'boxes', decimals: 0 },
  m: { label: 'meters', one: 'm', many: 'm', decimals: 3 },
  kg: { label: 'kilograms', one: 'kg', many: 'kg', decimals: 3 },
  L: { label: 'liters', one: 'L', many: 'L', decimals: 3 }
} as const;

export type Unit = keyof typeof units;

export const photoTypes = ['image/jpeg', 'image/png', 'image/webp'] as const;
