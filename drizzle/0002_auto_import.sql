CREATE TABLE `auto_import_rules` (
	`id` text PRIMARY KEY NOT NULL,
	`source` text NOT NULL,
	`match_type` text NOT NULL,
	`match_value` text NOT NULL,
	`category_id` text,
	`account_id` text,
	`ignore` integer DEFAULT false NOT NULL,
	`hit_count` integer DEFAULT 0 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_auto_import_rules_source_type_value` ON `auto_import_rules` (`source`,`match_type`,`match_value`);--> statement-breakpoint
CREATE INDEX `idx_auto_import_rules_match_value` ON `auto_import_rules` (`match_value`);--> statement-breakpoint
CREATE TABLE `pending_entries` (
	`id` text PRIMARY KEY NOT NULL,
	`source` text NOT NULL,
	`channel` text NOT NULL,
	`type` text NOT NULL,
	`amount` integer NOT NULL,
	`merchant` text,
	`occurred_at` text NOT NULL,
	`external_id` text,
	`category_hint` text,
	`status` text DEFAULT 'pending' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_pending_entries_status` ON `pending_entries` (`status`);--> statement-breakpoint
CREATE INDEX `idx_pending_entries_occurred_at` ON `pending_entries` (`occurred_at`);