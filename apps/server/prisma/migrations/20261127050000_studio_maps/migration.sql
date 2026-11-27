CREATE TABLE "StudioMap" (
    "id" UUID NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "tileSize" INTEGER NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "document" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE INDEX "StudioMap_updatedAt_id_idx" ON "StudioMap"("updatedAt", "id");

CREATE TABLE "StudioMapRevision" (
    "mapId" UUID NOT NULL,
    "revision" INTEGER NOT NULL,
    "authorId" UUID NOT NULL,
    "changedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "document" JSONB NOT NULL,
    PRIMARY KEY ("mapId", "revision"),
    CONSTRAINT "StudioMapRevision_mapId_fkey" FOREIGN KEY ("mapId")
        REFERENCES "StudioMap"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
