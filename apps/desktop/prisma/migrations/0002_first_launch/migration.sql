CREATE TABLE "Workspace" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "profileId" TEXT NOT NULL REFERENCES "Profile"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "name" TEXT NOT NULL,
  "color" TEXT,
  "isDefault" BOOLEAN NOT NULL DEFAULT 0 CHECK ("isDefault" IN (0, 1)),
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL
);

CREATE UNIQUE INDEX "Workspace_default_per_profile" ON "Workspace"("profileId") WHERE "isDefault" = 1;

CREATE TABLE "ProfileSettings" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "profileId" TEXT NOT NULL REFERENCES "Profile"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "quickPopupShortcut" TEXT,
  "noteShortcut" TEXT,
  "autoLaunch" BOOLEAN NOT NULL DEFAULT 0 CHECK ("autoLaunch" IN (0, 1)),
  "refreshInterval" INTEGER NOT NULL DEFAULT 30,
  "scanDepth" INTEGER NOT NULL DEFAULT 3,
  "theme" TEXT NOT NULL DEFAULT 'system',
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL
);

CREATE UNIQUE INDEX "ProfileSettings_profileId_key" ON "ProfileSettings"("profileId");

-- Prisma defaults do not run in SQL migrations. Generate a fresh UUIDv7 for each
-- row using the 48-bit Unix millisecond timestamp, version 7 and RFC variant.
CREATE TEMP VIEW "LaunchSeed" AS
SELECT "id" AS "profileId",
  lower(printf('%08x-%04x-7%s-%s%s-%s',
    CAST(unixepoch('subsec') * 1000 AS INTEGER) >> 16,
    CAST(unixepoch('subsec') * 1000 AS INTEGER) & 65535,
    substr(hex(randomblob(2)), 1, 3),
    substr('89ab', 1 + (random() & 3), 1),
    substr(hex(randomblob(2)), 1, 3),
    hex(randomblob(6)))) AS "newId",
  strftime('%Y-%m-%dT%H:%M:%fZ', 'now') AS "created"
FROM (
  SELECT "id" FROM "Profile"
  UNION ALL SELECT NULL WHERE NOT EXISTS (SELECT 1 FROM "Profile")
);

INSERT INTO "Profile" ("id", "createdAt", "updatedAt")
SELECT "newId", "created", "created" FROM "LaunchSeed" WHERE "profileId" IS NULL;

INSERT INTO "Workspace" ("id", "profileId", "name", "isDefault", "createdAt", "updatedAt")
SELECT "newId", "profileId", '기본', 1, "created", "created" FROM "LaunchSeed";

INSERT INTO "ProfileSettings" ("id", "profileId", "createdAt", "updatedAt")
SELECT "newId", "profileId", "created", "created" FROM "LaunchSeed";

DROP VIEW temp."LaunchSeed";
