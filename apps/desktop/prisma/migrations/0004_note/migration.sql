CREATE TABLE "Note" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "projectId" TEXT NOT NULL REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "content" TEXT NOT NULL CHECK (length(trim("content")) > 0),
  "isCompleted" BOOLEAN NOT NULL DEFAULT 0 CHECK ("isCompleted" IN (0, 1)),
  "isPinned" BOOLEAN NOT NULL DEFAULT 0 CHECK ("isPinned" IN (0, 1)),
  "completedAt" DATETIME,
  "deletedAt" DATETIME,
  "importedFromNoteId" TEXT,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL,
  CHECK (("isCompleted" = 1) = ("completedAt" IS NOT NULL)),
  CHECK ("isCompleted" = 0 OR "isPinned" = 0)
);

CREATE UNIQUE INDEX "Note_active_pin" ON "Note"("projectId")
  WHERE "deletedAt" IS NULL AND "isPinned" = 1;
CREATE UNIQUE INDEX "Note_projectId_importedFromNoteId_key" ON "Note"("projectId", "importedFromNoteId");
