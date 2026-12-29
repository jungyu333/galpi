CREATE TABLE "Project" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "workspaceId" TEXT NOT NULL REFERENCES "Workspace"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "name" TEXT NOT NULL,
  "path" TEXT NOT NULL,
  "normalizedPath" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'active',
  "isPinned" BOOLEAN NOT NULL DEFAULT 0 CHECK ("isPinned" IN (0, 1)),
  "lastOpenedAt" DATETIME,
  "deletedAt" DATETIME,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL
);

CREATE UNIQUE INDEX "Project_active_root" ON "Project"("normalizedPath") WHERE "deletedAt" IS NULL;
CREATE INDEX "Project_workspaceId_idx" ON "Project"("workspaceId");
