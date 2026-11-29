ALTER TABLE "Character" ADD COLUMN "factionId" UUID, ADD COLUMN "raceId" UUID;
ALTER TABLE "PublishedWorldMap" ADD COLUMN "origins" JSONB;
