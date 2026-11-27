CREATE TABLE "StudioAsset" (
    "id" UUID NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "bytes" INTEGER NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "metadata" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE INDEX "StudioAsset_updatedAt_id_idx" ON "StudioAsset"("updatedAt", "id");

CREATE TABLE "StudioAssetRevision" (
    "assetId" UUID NOT NULL,
    "revision" INTEGER NOT NULL,
    "authorId" UUID NOT NULL,
    "changedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "snapshot" JSONB NOT NULL,
    PRIMARY KEY ("assetId", "revision"),
    CONSTRAINT "StudioAssetRevision_assetId_fkey" FOREIGN KEY ("assetId")
        REFERENCES "StudioAsset"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
