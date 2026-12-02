CREATE TABLE "PublishedWorldMapChunk" (
    "publishedMapId" UUID NOT NULL,
    "chunkX" INTEGER NOT NULL,
    "chunkY" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "document" JSONB NOT NULL,
    CONSTRAINT "PublishedWorldMapChunk_pkey" PRIMARY KEY ("publishedMapId", "chunkX", "chunkY"),
    CONSTRAINT "PublishedWorldMapChunk_coordinates_check" CHECK ("chunkX" BETWEEN 0 AND 63 AND "chunkY" BETWEEN 0 AND 63),
    CONSTRAINT "PublishedWorldMapChunk_sha256_check" CHECK ("sha256" ~ '^[0-9a-f]{64}$'),
    CONSTRAINT "PublishedWorldMapChunk_publishedMapId_fkey" FOREIGN KEY ("publishedMapId")
        REFERENCES "PublishedWorldMap"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
