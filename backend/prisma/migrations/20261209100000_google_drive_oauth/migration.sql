CREATE TABLE `google_drive_connections` (
  `id` VARCHAR(191) NOT NULL,
  `owner_id` VARCHAR(191) NOT NULL,
  `email` VARCHAR(255) NOT NULL,
  `encrypted_access_token` TEXT NOT NULL,
  `encrypted_refresh_token` TEXT NOT NULL,
  `access_token_expires_at` DATETIME(3) NOT NULL,
  `revoked_at` DATETIME(3) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL,
  UNIQUE INDEX `google_drive_connections_owner_id_key` (`owner_id`),
  PRIMARY KEY (`id`),
  CONSTRAINT `google_drive_connections_owner_id_fkey` FOREIGN KEY (`owner_id`) REFERENCES `owners` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `google_drive_oauth_states` (
  `state_hash` CHAR(64) NOT NULL,
  `owner_id` VARCHAR(191) NOT NULL,
  `expires_at` DATETIME(3) NOT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX `google_drive_oauth_states_owner_id_expires_at_idx` (`owner_id`, `expires_at`),
  INDEX `google_drive_oauth_states_expires_at_idx` (`expires_at`),
  PRIMARY KEY (`state_hash`),
  CONSTRAINT `google_drive_oauth_states_owner_id_fkey` FOREIGN KEY (`owner_id`) REFERENCES `owners` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
