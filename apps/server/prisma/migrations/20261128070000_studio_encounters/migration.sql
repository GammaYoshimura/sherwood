CREATE TABLE "StudioEncounter" (
    "id" UUID NOT NULL PRIMARY KEY,
    "kind" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "document" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE INDEX "StudioEncounter_kind_updatedAt_id_idx" ON "StudioEncounter"("kind", "updatedAt", "id");

CREATE TABLE "StudioEncounterRevision" (
    "encounterId" UUID NOT NULL,
    "revision" INTEGER NOT NULL,
    "authorId" UUID NOT NULL,
    "changedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "document" JSONB NOT NULL,
    PRIMARY KEY ("encounterId", "revision"),
    CONSTRAINT "StudioEncounterRevision_encounterId_fkey" FOREIGN KEY ("encounterId")
        REFERENCES "StudioEncounter"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
