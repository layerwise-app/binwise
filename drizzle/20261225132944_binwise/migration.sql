CREATE TABLE `bin` (
	`id` text PRIMARY KEY,
	`workspace_id` text NOT NULL,
	`location_id` text NOT NULL,
	`code` text NOT NULL,
	`name` text DEFAULT '' NOT NULL,
	`x` integer DEFAULT 0 NOT NULL,
	`y` integer DEFAULT 0 NOT NULL,
	`width` integer DEFAULT 3 NOT NULL,
	`height` integer DEFAULT 1 NOT NULL,
	`archived_at` integer,
	CONSTRAINT `fk_bin_workspace_id_workspace_id_fk` FOREIGN KEY (`workspace_id`) REFERENCES `workspace`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_bin_location_id_location_id_fk` FOREIGN KEY (`location_id`) REFERENCES `location`(`id`)
);
--> statement-breakpoint
CREATE TABLE `count_line` (
	`id` text PRIMARY KEY,
	`workspace_id` text NOT NULL,
	`count_id` text NOT NULL,
	`item_id` text NOT NULL,
	`bin_id` text NOT NULL,
	`expected` integer,
	`counted` integer,
	`counted_by` text,
	`counted_at` integer,
	CONSTRAINT `fk_count_line_workspace_id_workspace_id_fk` FOREIGN KEY (`workspace_id`) REFERENCES `workspace`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_count_line_count_id_stock_count_id_fk` FOREIGN KEY (`count_id`) REFERENCES `stock_count`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_count_line_item_id_item_id_fk` FOREIGN KEY (`item_id`) REFERENCES `item`(`id`),
	CONSTRAINT `fk_count_line_bin_id_bin_id_fk` FOREIGN KEY (`bin_id`) REFERENCES `bin`(`id`)
);
--> statement-breakpoint
CREATE TABLE `email_day` (
	`workspace_id` text NOT NULL,
	`day` text NOT NULL,
	`kind` text NOT NULL,
	`sent` integer NOT NULL,
	CONSTRAINT `email_day_pk` PRIMARY KEY(`workspace_id`, `day`, `kind`),
	CONSTRAINT `fk_email_day_workspace_id_workspace_id_fk` FOREIGN KEY (`workspace_id`) REFERENCES `workspace`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `invitation` (
	`id` text PRIMARY KEY,
	`workspace_id` text NOT NULL,
	`email` text NOT NULL,
	`role` text NOT NULL,
	`token_hash` text NOT NULL UNIQUE,
	`invited_by` text NOT NULL,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	`accepted_at` integer,
	`accepted_by` text,
	`revoked_at` integer,
	CONSTRAINT `fk_invitation_workspace_id_workspace_id_fk` FOREIGN KEY (`workspace_id`) REFERENCES `workspace`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `item` (
	`id` text PRIMARY KEY,
	`workspace_id` text NOT NULL,
	`sku` text NOT NULL,
	`name` text NOT NULL,
	`category` text DEFAULT '' NOT NULL,
	`drawing` text DEFAULT 'box' NOT NULL,
	`unit` text DEFAULT 'pcs' NOT NULL,
	`barcode` text,
	`cost` integer DEFAULT 0 NOT NULL,
	`min_qty` integer DEFAULT 0 NOT NULL,
	`pack_qty` integer DEFAULT 1000 NOT NULL,
	`supplier_id` text,
	`home_bin_id` text,
	`photo_key` text,
	`on_hand` integer DEFAULT 0 NOT NULL,
	`low_notified_at` integer,
	`search` text NOT NULL,
	`created_at` integer NOT NULL,
	`archived_at` integer,
	CONSTRAINT `fk_item_workspace_id_workspace_id_fk` FOREIGN KEY (`workspace_id`) REFERENCES `workspace`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_item_supplier_id_supplier_id_fk` FOREIGN KEY (`supplier_id`) REFERENCES `supplier`(`id`) ON DELETE SET NULL,
	CONSTRAINT `fk_item_home_bin_id_bin_id_fk` FOREIGN KEY (`home_bin_id`) REFERENCES `bin`(`id`) ON DELETE SET NULL
);
--> statement-breakpoint
CREATE TABLE `level` (
	`item_id` text NOT NULL,
	`bin_id` text NOT NULL,
	`workspace_id` text NOT NULL,
	`qty` integer DEFAULT 0 NOT NULL,
	CONSTRAINT `level_pk` PRIMARY KEY(`item_id`, `bin_id`),
	CONSTRAINT `fk_level_item_id_item_id_fk` FOREIGN KEY (`item_id`) REFERENCES `item`(`id`),
	CONSTRAINT `fk_level_bin_id_bin_id_fk` FOREIGN KEY (`bin_id`) REFERENCES `bin`(`id`),
	CONSTRAINT `fk_level_workspace_id_workspace_id_fk` FOREIGN KEY (`workspace_id`) REFERENCES `workspace`(`id`) ON DELETE CASCADE,
	CONSTRAINT "level_not_negative" CHECK("qty" >= 0)
);
--> statement-breakpoint
CREATE TABLE `location` (
	`id` text PRIMARY KEY,
	`workspace_id` text NOT NULL,
	`name` text NOT NULL,
	`plan_width` integer DEFAULT 24 NOT NULL,
	`plan_height` integer DEFAULT 14 NOT NULL,
	`fixtures` text DEFAULT '[]' NOT NULL,
	`position` integer DEFAULT 0 NOT NULL,
	CONSTRAINT `fk_location_workspace_id_workspace_id_fk` FOREIGN KEY (`workspace_id`) REFERENCES `workspace`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `membership` (
	`workspace_id` text NOT NULL,
	`user_id` text NOT NULL,
	`role` text NOT NULL,
	`notify_low` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	CONSTRAINT `membership_pk` PRIMARY KEY(`workspace_id`, `user_id`),
	CONSTRAINT `fk_membership_workspace_id_workspace_id_fk` FOREIGN KEY (`workspace_id`) REFERENCES `workspace`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_membership_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `movement` (
	`seq` integer PRIMARY KEY AUTOINCREMENT,
	`id` text NOT NULL UNIQUE,
	`workspace_id` text NOT NULL,
	`request_id` text NOT NULL,
	`line` integer NOT NULL,
	`type` text NOT NULL,
	`item_id` text NOT NULL,
	`bin_id` text NOT NULL,
	`other_bin_id` text,
	`delta` integer NOT NULL,
	`before` integer NOT NULL,
	`after` integer NOT NULL,
	`reason` text,
	`note` text,
	`user_id` text,
	`user_name` text NOT NULL,
	`created_at` integer NOT NULL,
	`reverses_id` text UNIQUE,
	`order_line_id` text,
	`count_id` text,
	CONSTRAINT `fk_movement_workspace_id_workspace_id_fk` FOREIGN KEY (`workspace_id`) REFERENCES `workspace`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_movement_item_id_item_id_fk` FOREIGN KEY (`item_id`) REFERENCES `item`(`id`),
	CONSTRAINT `fk_movement_bin_id_bin_id_fk` FOREIGN KEY (`bin_id`) REFERENCES `bin`(`id`)
);
--> statement-breakpoint
CREATE TABLE `order_line` (
	`id` text PRIMARY KEY,
	`workspace_id` text NOT NULL,
	`order_id` text NOT NULL,
	`item_id` text NOT NULL,
	`qty` integer NOT NULL,
	`received` integer DEFAULT 0 NOT NULL,
	`cost` integer NOT NULL,
	CONSTRAINT `fk_order_line_workspace_id_workspace_id_fk` FOREIGN KEY (`workspace_id`) REFERENCES `workspace`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_order_line_order_id_purchase_order_id_fk` FOREIGN KEY (`order_id`) REFERENCES `purchase_order`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_order_line_item_id_item_id_fk` FOREIGN KEY (`item_id`) REFERENCES `item`(`id`),
	CONSTRAINT "order_line_received" CHECK("received" >= 0 AND "received" <= "qty")
);
--> statement-breakpoint
CREATE TABLE `purchase_order` (
	`id` text PRIMARY KEY,
	`workspace_id` text NOT NULL,
	`number` integer NOT NULL,
	`supplier_id` text NOT NULL,
	`status` text NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`created_by` text NOT NULL,
	`created_at` integer NOT NULL,
	`sent_at` integer,
	`expected_at` integer,
	`received_at` integer,
	CONSTRAINT `fk_purchase_order_workspace_id_workspace_id_fk` FOREIGN KEY (`workspace_id`) REFERENCES `workspace`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_purchase_order_supplier_id_supplier_id_fk` FOREIGN KEY (`supplier_id`) REFERENCES `supplier`(`id`)
);
--> statement-breakpoint
CREATE TABLE `saved_filter` (
	`id` text PRIMARY KEY,
	`workspace_id` text NOT NULL,
	`name` text NOT NULL,
	`query` text NOT NULL,
	`created_at` integer NOT NULL,
	CONSTRAINT `fk_saved_filter_workspace_id_workspace_id_fk` FOREIGN KEY (`workspace_id`) REFERENCES `workspace`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `stock_count` (
	`id` text PRIMARY KEY,
	`workspace_id` text NOT NULL,
	`number` integer NOT NULL,
	`name` text NOT NULL,
	`status` text NOT NULL,
	`created_by` text NOT NULL,
	`created_at` integer NOT NULL,
	`posted_at` integer,
	CONSTRAINT `fk_stock_count_workspace_id_workspace_id_fk` FOREIGN KEY (`workspace_id`) REFERENCES `workspace`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `supplier` (
	`id` text PRIMARY KEY,
	`workspace_id` text NOT NULL,
	`name` text NOT NULL,
	`email` text DEFAULT '' NOT NULL,
	`phone` text DEFAULT '' NOT NULL,
	`lead_days` integer DEFAULT 7 NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	CONSTRAINT `fk_supplier_workspace_id_workspace_id_fk` FOREIGN KEY (`workspace_id`) REFERENCES `workspace`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `workspace` (
	`id` text PRIMARY KEY,
	`name` text NOT NULL,
	`currency` text DEFAULT 'USD' NOT NULL,
	`created_by` text,
	`created_at` integer NOT NULL,
	CONSTRAINT `fk_workspace_created_by_user_id_fk` FOREIGN KEY (`created_by`) REFERENCES `user`(`id`) ON DELETE SET NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `bin_code_idx` ON `bin` (`workspace_id`,`code`);--> statement-breakpoint
CREATE INDEX `bin_location_idx` ON `bin` (`location_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `count_line_idx` ON `count_line` (`count_id`,`bin_id`,`item_id`);--> statement-breakpoint
CREATE INDEX `count_line_item_idx` ON `count_line` (`item_id`);--> statement-breakpoint
CREATE INDEX `count_line_bin_idx` ON `count_line` (`bin_id`);--> statement-breakpoint
CREATE INDEX `count_line_workspace_idx` ON `count_line` (`workspace_id`);--> statement-breakpoint
CREATE INDEX `invitation_workspace_idx` ON `invitation` (`workspace_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `item_sku_idx` ON `item` (`workspace_id`,`sku`);--> statement-breakpoint
CREATE UNIQUE INDEX `item_barcode_idx` ON `item` (`workspace_id`,`barcode`);--> statement-breakpoint
CREATE INDEX `item_name_idx` ON `item` (`workspace_id`,`archived_at`,`name`);--> statement-breakpoint
CREATE INDEX `item_supplier_idx` ON `item` (`supplier_id`);--> statement-breakpoint
CREATE INDEX `item_home_bin_idx` ON `item` (`home_bin_id`);--> statement-breakpoint
CREATE INDEX `level_bin_idx` ON `level` (`bin_id`);--> statement-breakpoint
CREATE INDEX `level_workspace_idx` ON `level` (`workspace_id`);--> statement-breakpoint
CREATE INDEX `location_workspace_idx` ON `location` (`workspace_id`);--> statement-breakpoint
CREATE INDEX `membership_user_idx` ON `membership` (`user_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `movement_request_idx` ON `movement` (`workspace_id`,`request_id`,`line`);--> statement-breakpoint
CREATE INDEX `movement_item_idx` ON `movement` (`item_id`,`bin_id`);--> statement-breakpoint
CREATE INDEX `movement_bin_idx` ON `movement` (`bin_id`);--> statement-breakpoint
CREATE INDEX `movement_time_idx` ON `movement` (`workspace_id`,`created_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `order_line_item_idx` ON `order_line` (`order_id`,`item_id`);--> statement-breakpoint
CREATE INDEX `order_line_by_item_idx` ON `order_line` (`item_id`);--> statement-breakpoint
CREATE INDEX `order_line_workspace_idx` ON `order_line` (`workspace_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `order_number_idx` ON `purchase_order` (`workspace_id`,`number`);--> statement-breakpoint
CREATE INDEX `order_supplier_idx` ON `purchase_order` (`supplier_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `saved_filter_name_idx` ON `saved_filter` (`workspace_id`,`name`);--> statement-breakpoint
CREATE UNIQUE INDEX `count_number_idx` ON `stock_count` (`workspace_id`,`number`);--> statement-breakpoint
CREATE UNIQUE INDEX `supplier_name_idx` ON `supplier` (`workspace_id`,`name`);