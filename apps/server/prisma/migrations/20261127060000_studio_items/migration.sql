CREATE TABLE "StudioItem" (
    "id" UUID NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "rarity" TEXT NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "document" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE INDEX "StudioItem_updatedAt_id_idx" ON "StudioItem"("updatedAt", "id");

CREATE TABLE "StudioItemRevision" (
    "itemId" UUID NOT NULL,
    "revision" INTEGER NOT NULL,
    "authorId" UUID NOT NULL,
    "changedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "document" JSONB NOT NULL,
    PRIMARY KEY ("itemId", "revision"),
    CONSTRAINT "StudioItemRevision_itemId_fkey" FOREIGN KEY ("itemId")
        REFERENCES "StudioItem"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
