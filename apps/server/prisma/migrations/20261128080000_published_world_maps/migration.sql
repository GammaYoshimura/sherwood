ALTER TABLE "Character" ADD COLUMN "positionMapId" UUID;

CREATE TABLE "PublishedWorldMap" (
    "id" UUID NOT NULL,
    "mapId" UUID NOT NULL,
    "revision" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "manifest" JSONB NOT NULL,
    "authorId" UUID NOT NULL,
    "publishedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PublishedWorldMap_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ActiveWorldMap" (
    "slot" TEXT NOT NULL,
    "releaseId" UUID NOT NULL,
    CONSTRAINT "ActiveWorldMap_pkey" PRIMARY KEY ("slot"),
    CONSTRAINT "ActiveWorldMap_releaseId_fkey" FOREIGN KEY ("releaseId")
        REFERENCES "PublishedWorldMap"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
