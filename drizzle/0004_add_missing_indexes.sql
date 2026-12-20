CREATE INDEX `playlists_user_id_idx` ON `playlists` (`user_id`);--> statement-breakpoint
CREATE INDEX `songs_downloaded_idx` ON `songs` (`song_path`) WHERE "songs"."song_path" IS NOT NULL;--> statement-breakpoint
CREATE INDEX `spotlights_created_at_idx` ON `spotlights` (`created_at`);