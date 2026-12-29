CREATE TABLE "LaunchTool" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "profileId" TEXT NOT NULL REFERENCES "Profile"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "key" TEXT NOT NULL,
  "type" TEXT NOT NULL CHECK ("type" IN ('editor', 'terminal')),
  "name" TEXT NOT NULL,
  "executable" TEXT NOT NULL,
  "arguments" TEXT NOT NULL CHECK (json_valid("arguments") AND json_type("arguments") = 'array'),
  "isCustom" BOOLEAN NOT NULL DEFAULT 0 CHECK ("isCustom" IN (0, 1)),
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL
);

CREATE UNIQUE INDEX "LaunchTool_profileId_key_key" ON "LaunchTool"("profileId", "key");

ALTER TABLE "ProfileSettings" ADD COLUMN "defaultEditorId" TEXT
  REFERENCES "LaunchTool"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ProfileSettings" ADD COLUMN "defaultTerminalId" TEXT
  REFERENCES "LaunchTool"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TRIGGER "ProfileSettings_launch_tool_insert"
BEFORE INSERT ON "ProfileSettings"
WHEN (NEW."defaultEditorId" IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM "LaunchTool"
  WHERE "id" = NEW."defaultEditorId" AND "profileId" = NEW."profileId" AND "type" = 'editor'
)) OR (NEW."defaultTerminalId" IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM "LaunchTool"
  WHERE "id" = NEW."defaultTerminalId" AND "profileId" = NEW."profileId" AND "type" = 'terminal'
))
BEGIN
  SELECT RAISE(ABORT, 'Invalid launch tool default');
END;

CREATE TRIGGER "ProfileSettings_launch_tool_update"
BEFORE UPDATE OF "profileId", "defaultEditorId", "defaultTerminalId" ON "ProfileSettings"
WHEN (NEW."defaultEditorId" IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM "LaunchTool"
  WHERE "id" = NEW."defaultEditorId" AND "profileId" = NEW."profileId" AND "type" = 'editor'
)) OR (NEW."defaultTerminalId" IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM "LaunchTool"
  WHERE "id" = NEW."defaultTerminalId" AND "profileId" = NEW."profileId" AND "type" = 'terminal'
))
BEGIN
  SELECT RAISE(ABORT, 'Invalid launch tool default');
END;

CREATE TRIGGER "LaunchTool_scope_update"
BEFORE UPDATE OF "profileId", "type" ON "LaunchTool"
WHEN (NEW."profileId" <> OLD."profileId" OR NEW."type" <> OLD."type")
  AND EXISTS (
    SELECT 1 FROM "ProfileSettings"
    WHERE "defaultEditorId" = OLD."id" OR "defaultTerminalId" = OLD."id"
  )
BEGIN
  SELECT RAISE(ABORT, 'Invalid launch tool scope change');
END;
