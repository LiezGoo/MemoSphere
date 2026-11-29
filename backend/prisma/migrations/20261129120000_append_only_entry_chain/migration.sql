ALTER TABLE `owners`
  ADD COLUMN `finalizedEntryCount` INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN `finalizedEntryHead` CHAR(64) NOT NULL DEFAULT '0000000000000000000000000000000000000000000000000000000000000000';

CREATE TABLE `finalized_diary_entries` (
  `id` VARCHAR(191) NOT NULL,
  `ownerId` VARCHAR(191) NOT NULL,
  `sequence` INTEGER NOT NULL,
  `content` LONGTEXT NOT NULL,
  `entryType` VARCHAR(80) NOT NULL,
  `createdAt` DATETIME(3) NOT NULL,
  `previousHash` CHAR(64) NOT NULL,
  `hash` CHAR(64) NOT NULL,
  UNIQUE INDEX `finalized_diary_entries_ownerId_sequence_key`(`ownerId`, `sequence`),
  UNIQUE INDEX `finalized_diary_entries_ownerId_id_key`(`ownerId`, `id`),
  INDEX `finalized_diary_entries_ownerId_sequence_idx`(`ownerId`, `sequence`),
  PRIMARY KEY (`id`),
  CONSTRAINT `finalized_diary_entries_ownerId_fkey` FOREIGN KEY (`ownerId`) REFERENCES `owners`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TRIGGER `finalized_diary_entries_no_update` BEFORE UPDATE ON `finalized_diary_entries`
FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Finalized diary entries are append-only';
CREATE TRIGGER `finalized_diary_entries_no_delete` BEFORE DELETE ON `finalized_diary_entries`
FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Finalized diary entries are append-only';
