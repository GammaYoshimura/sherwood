ALTER TABLE "PublishedWorldMap" ADD COLUMN "worldId" UUID;

CREATE UNIQUE INDEX "PublishedWorldMap_worldId_mapId_key" ON "PublishedWorldMap"("worldId", "mapId");

ALTER TABLE "PublishedWorldMap" ADD CONSTRAINT "PublishedWorldMap_worldId_fkey"
    FOREIGN KEY ("worldId") REFERENCES "PublishedWorldMap"("id") ON DELETE CASCADE ON UPDATE CASCADE;
