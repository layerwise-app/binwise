import { sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex
} from 'drizzle-orm/sqlite-core';

// Better Auth tables. After adding an auth plugin, run
// `pnpm run auth:generate --yes`, copy only its new tables and columns from the
// generated `auth-schema.ts` into this section, then delete that file.

export const user = sqliteTable('user', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: integer('email_verified', { mode: 'boolean' })
    .notNull()
    .default(false),
  image: text('image'),
  createdAt: integer('created_at', { mode: 'timestamp' })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer('updated_at', { mode: 'timestamp' })
    .notNull()
    .$defaultFn(() => new Date()),
  role: text('role'),
  banned: integer('banned', { mode: 'boolean' }).default(false),
  banReason: text('ban_reason'),
  banExpires: integer('ban_expires', { mode: 'timestamp' })
});

export const session = sqliteTable('session', {
  id: text('id').primaryKey(),
  expiresAt: integer('expires_at', { mode: 'timestamp' }).notNull(),
  token: text('token').notNull().unique(),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp' }).notNull(),
  ipAddress: text('ip_address'),
  userAgent: text('user_agent'),
  userId: text('user_id')
    .notNull()
    .references(() => user.id, { onDelete: 'cascade' }),
  impersonatedBy: text('impersonated_by')
});

export const account = sqliteTable('account', {
  id: text('id').primaryKey(),
  accountId: text('account_id').notNull(),
  providerId: text('provider_id').notNull(),
  userId: text('user_id')
    .notNull()
    .references(() => user.id, { onDelete: 'cascade' }),
  accessToken: text('access_token'),
  refreshToken: text('refresh_token'),
  idToken: text('id_token'),
  accessTokenExpiresAt: integer('access_token_expires_at', {
    mode: 'timestamp'
  }),
  refreshTokenExpiresAt: integer('refresh_token_expires_at', {
    mode: 'timestamp'
  }),
  scope: text('scope'),
  password: text('password'),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp' }).notNull()
});

export const verification = sqliteTable('verification', {
  id: text('id').primaryKey(),
  identifier: text('identifier').notNull(),
  value: text('value').notNull(),
  expiresAt: integer('expires_at', { mode: 'timestamp' }).notNull(),
  createdAt: integer('created_at', { mode: 'timestamp' }).$defaultFn(
    () => new Date()
  ),
  updatedAt: integer('updated_at', { mode: 'timestamp' }).$defaultFn(
    () => new Date()
  )
});

// Binwise tables. Times are milliseconds. Quantities are whole thousandths and
// costs whole cents, so sums stay exact. `src/core/services` holds the queries.

const workspaceId = () =>
  text('workspace_id')
    .notNull()
    .references(() => workspace.id, { onDelete: 'cascade' });

export const workspace = sqliteTable('workspace', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  currency: text('currency').notNull().default('USD'),
  /** Decides when a calendar day starts, for everyone in the workspace. */
  timeZone: text('time_zone').notNull().default('UTC'),
  createdBy: text('created_by').references(() => user.id, {
    onDelete: 'set null'
  }),
  createdAt: integer('created_at').notNull()
});

export const membership = sqliteTable(
  'membership',
  {
    workspaceId: workspaceId(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    role: text('role', { enum: ['owner', 'manager', 'staff'] }).notNull(),
    /** Emails this person when an item falls below its minimum. */
    notifyLow: integer('notify_low').notNull().default(0),
    createdAt: integer('created_at').notNull()
  },
  (table) => [
    primaryKey({ columns: [table.workspaceId, table.userId] }),
    index('membership_user_idx').on(table.userId)
  ]
);

export const invitation = sqliteTable(
  'invitation',
  {
    id: text('id').primaryKey(),
    workspaceId: workspaceId(),
    email: text('email').notNull(),
    role: text('role', { enum: ['owner', 'manager', 'staff'] }).notNull(),
    /** SHA-256 of the token in the emailed link. */
    tokenHash: text('token_hash').notNull().unique(),
    invitedBy: text('invited_by').notNull(),
    createdAt: integer('created_at').notNull(),
    expiresAt: integer('expires_at').notNull(),
    acceptedAt: integer('accepted_at'),
    acceptedBy: text('accepted_by'),
    revokedAt: integer('revoked_at')
  },
  (table) => [index('invitation_workspace_idx').on(table.workspaceId)]
);

export const location = sqliteTable(
  'location',
  {
    id: text('id').primaryKey(),
    workspaceId: workspaceId(),
    name: text('name').notNull(),
    /** Size of the drawn floor plan, in half-meter squares. */
    planWidth: integer('plan_width').notNull().default(24),
    planHeight: integer('plan_height').notNull().default(14),
    /** Drawn context such as doors and benches: a JSON list of Fixture. */
    fixtures: text('fixtures').notNull().default('[]'),
    position: integer('position').notNull().default(0)
  },
  (table) => [index('location_workspace_idx').on(table.workspaceId)]
);

export const bin = sqliteTable(
  'bin',
  {
    id: text('id').primaryKey(),
    workspaceId: workspaceId(),
    locationId: text('location_id')
      .notNull()
      .references(() => location.id),
    code: text('code').notNull(),
    name: text('name').notNull().default(''),
    x: integer('x').notNull().default(0),
    y: integer('y').notNull().default(0),
    width: integer('width').notNull().default(3),
    height: integer('height').notNull().default(1),
    archivedAt: integer('archived_at')
  },
  (table) => [
    uniqueIndex('bin_code_idx').on(table.workspaceId, table.code),
    index('bin_location_idx').on(table.locationId)
  ]
);

export const supplier = sqliteTable(
  'supplier',
  {
    id: text('id').primaryKey(),
    workspaceId: workspaceId(),
    name: text('name').notNull(),
    email: text('email').notNull().default(''),
    phone: text('phone').notNull().default(''),
    leadDays: integer('lead_days').notNull().default(7),
    note: text('note').notNull().default('')
  },
  (table) => [uniqueIndex('supplier_name_idx').on(table.workspaceId, table.name)]
);

export const item = sqliteTable(
  'item',
  {
    id: text('id').primaryKey(),
    workspaceId: workspaceId(),
    sku: text('sku').notNull(),
    name: text('name').notNull(),
    category: text('category').notNull().default(''),
    /** Which line drawing stands for the item. */
    drawing: text('drawing').notNull().default('box'),
    unit: text('unit').notNull().default('pcs'),
    barcode: text('barcode'),
    cost: integer('cost').notNull().default(0),
    minQty: integer('min_qty').notNull().default(0),
    /** Order in multiples of this. */
    packQty: integer('pack_qty').notNull().default(1000),
    supplierId: text('supplier_id').references(() => supplier.id, {
      onDelete: 'set null'
    }),
    homeBinId: text('home_bin_id').references(() => bin.id, {
      onDelete: 'set null'
    }),
    photoKey: text('photo_key'),
    /** The sum of the item's levels, kept in the same transaction. */
    onHand: integer('on_hand').notNull().default(0),
    /** Set when the low-stock notice went out, cleared when stock recovers. */
    lowNotifiedAt: integer('low_notified_at'),
    /** Lowercase SKU, name, barcode and category for searching. */
    search: text('search').notNull(),
    createdAt: integer('created_at').notNull(),
    archivedAt: integer('archived_at')
  },
  (table) => [
    uniqueIndex('item_sku_idx').on(table.workspaceId, table.sku),
    uniqueIndex('item_barcode_idx').on(table.workspaceId, table.barcode),
    index('item_name_idx').on(table.workspaceId, table.archivedAt, table.name),
    index('item_supplier_idx').on(table.supplierId),
    index('item_home_bin_idx').on(table.homeBinId)
  ]
);

/** What is in each bin now. Always equal to the sum of its movements. */
export const level = sqliteTable(
  'level',
  {
    itemId: text('item_id')
      .notNull()
      .references(() => item.id),
    binId: text('bin_id')
      .notNull()
      .references(() => bin.id),
    workspaceId: workspaceId(),
    qty: integer('qty').notNull().default(0)
  },
  (table) => [
    primaryKey({ columns: [table.itemId, table.binId] }),
    index('level_bin_idx').on(table.binId),
    index('level_workspace_idx').on(table.workspaceId),
    check('level_not_negative', sql`${table.qty} >= 0`)
  ]
);

/**
 * The source of truth. Rows are only ever inserted. A transfer is two rows, one
 * per bin, with the same request ID.
 */
export const movement = sqliteTable(
  'movement',
  {
    seq: integer('seq').primaryKey({ autoIncrement: true }),
    id: text('id').notNull().unique(),
    workspaceId: workspaceId(),
    /** Chosen by the sender, so a repeated request counts once. */
    requestId: text('request_id').notNull(),
    line: integer('line').notNull(),
    type: text('type', {
      enum: ['receive', 'take', 'transfer', 'adjust', 'count']
    }).notNull(),
    itemId: text('item_id')
      .notNull()
      .references(() => item.id),
    binId: text('bin_id')
      .notNull()
      .references(() => bin.id),
    /** The other bin of a transfer. */
    otherBinId: text('other_bin_id'),
    delta: integer('delta').notNull(),
    before: integer('before').notNull(),
    after: integer('after').notNull(),
    reason: text('reason'),
    note: text('note'),
    userId: text('user_id'),
    /** The person's name at the time, so history reads the same later. */
    userName: text('user_name').notNull(),
    createdAt: integer('created_at').notNull(),
    /** The movement this one corrects. A movement can be corrected once. */
    reversesId: text('reverses_id').unique(),
    orderLineId: text('order_line_id'),
    countId: text('count_id')
  },
  (table) => [
    uniqueIndex('movement_request_idx').on(
      table.workspaceId,
      table.requestId,
      table.line
    ),
    index('movement_item_idx').on(table.itemId, table.binId),
    index('movement_bin_idx').on(table.binId),
    index('movement_time_idx').on(table.workspaceId, table.createdAt)
  ]
);

export const purchaseOrder = sqliteTable(
  'purchase_order',
  {
    id: text('id').primaryKey(),
    workspaceId: workspaceId(),
    number: integer('number').notNull(),
    supplierId: text('supplier_id')
      .notNull()
      .references(() => supplier.id),
    status: text('status', {
      enum: ['draft', 'sent', 'partly', 'received']
    }).notNull(),
    note: text('note').notNull().default(''),
    createdBy: text('created_by').notNull(),
    createdAt: integer('created_at').notNull(),
    sentAt: integer('sent_at'),
    /** A calendar day such as 2026-12-25, not a moment. */
    expectedOn: text('expected_on'),
    receivedAt: integer('received_at')
  },
  (table) => [
    uniqueIndex('order_number_idx').on(table.workspaceId, table.number),
    index('order_supplier_idx').on(table.supplierId)
  ]
);

export const orderLine = sqliteTable(
  'order_line',
  {
    id: text('id').primaryKey(),
    workspaceId: workspaceId(),
    orderId: text('order_id')
      .notNull()
      .references(() => purchaseOrder.id, { onDelete: 'cascade' }),
    itemId: text('item_id')
      .notNull()
      .references(() => item.id),
    qty: integer('qty').notNull(),
    received: integer('received').notNull().default(0),
    cost: integer('cost').notNull()
  },
  (table) => [
    uniqueIndex('order_line_item_idx').on(table.orderId, table.itemId),
    index('order_line_by_item_idx').on(table.itemId),
    index('order_line_workspace_idx').on(table.workspaceId),
    check(
      'order_line_received',
      sql`${table.received} >= 0 AND ${table.received} <= ${table.qty}`
    )
  ]
);

export const stockCount = sqliteTable(
  'stock_count',
  {
    id: text('id').primaryKey(),
    workspaceId: workspaceId(),
    number: integer('number').notNull(),
    name: text('name').notNull(),
    status: text('status', { enum: ['counting', 'review', 'posted'] }).notNull(),
    createdBy: text('created_by').notNull(),
    createdAt: integer('created_at').notNull(),
    postedAt: integer('posted_at')
  },
  (table) => [uniqueIndex('count_number_idx').on(table.workspaceId, table.number)]
);

export const countLine = sqliteTable(
  'count_line',
  {
    id: text('id').primaryKey(),
    workspaceId: workspaceId(),
    countId: text('count_id')
      .notNull()
      .references(() => stockCount.id, { onDelete: 'cascade' }),
    itemId: text('item_id')
      .notNull()
      .references(() => item.id),
    binId: text('bin_id')
      .notNull()
      .references(() => bin.id),
    /** The level at the moment the line was counted. Hidden while counting. */
    expected: integer('expected'),
    counted: integer('counted'),
    countedBy: text('counted_by'),
    countedAt: integer('counted_at')
  },
  (table) => [
    uniqueIndex('count_line_idx').on(table.countId, table.binId, table.itemId),
    index('count_line_item_idx').on(table.itemId),
    index('count_line_bin_idx').on(table.binId),
    index('count_line_workspace_idx').on(table.workspaceId)
  ]
);

export const savedFilter = sqliteTable(
  'saved_filter',
  {
    id: text('id').primaryKey(),
    workspaceId: workspaceId(),
    name: text('name').notNull(),
    /** The Items page's search parameters as JSON. */
    query: text('query').notNull(),
    createdAt: integer('created_at').notNull()
  },
  (table) => [
    uniqueIndex('saved_filter_name_idx').on(table.workspaceId, table.name)
  ]
);

/** Emails a workspace sent per UTC day, for the daily caps. */
export const emailDay = sqliteTable(
  'email_day',
  {
    workspaceId: workspaceId(),
    day: text('day').notNull(),
    kind: text('kind', { enum: ['low', 'invite'] }).notNull(),
    sent: integer('sent').notNull()
  },
  (table) => [primaryKey({ columns: [table.workspaceId, table.day, table.kind] })]
);
