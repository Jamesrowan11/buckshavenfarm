-- Zoho CRM / Books links on users, and a settings table for the Zoho connection.
ALTER TABLE `User` ADD COLUMN `zohoCrmId` VARCHAR(191) NULL,
    ADD COLUMN `zohoBooksId` VARCHAR(191) NULL;

CREATE TABLE `Setting` (
    `key` VARCHAR(100) NOT NULL,
    `value` TEXT NOT NULL,
    `updatedAt` DATETIME(3) NOT NULL,

    PRIMARY KEY (`key`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
