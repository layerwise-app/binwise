ALTER TABLE `purchase_order` ADD `expected_on` text;--> statement-breakpoint
ALTER TABLE `workspace` ADD `time_zone` text DEFAULT 'UTC' NOT NULL;