CREATE TABLE "CharacterItem" (
  "characterId" UUID NOT NULL, "slot" INTEGER NOT NULL, "itemId" UUID NOT NULL,
  "revision" INTEGER NOT NULL, "quantity" INTEGER NOT NULL, "document" JSONB NOT NULL,
  CONSTRAINT "CharacterItem_pkey" PRIMARY KEY ("characterId", "slot"),
  CONSTRAINT "CharacterItem_characterId_fkey" FOREIGN KEY ("characterId") REFERENCES "Character"("id") ON DELETE CASCADE,
  CONSTRAINT "CharacterItem_slot_check" CHECK ("slot" >= 0 AND "slot" < 24),
  CONSTRAINT "CharacterItem_quantity_check" CHECK ("quantity" > 0)
);
CREATE TABLE "CharacterLoot" (
  "id" UUID NOT NULL, "characterId" UUID NOT NULL, "stageId" UUID NOT NULL,
  "x" DOUBLE PRECISION NOT NULL, "y" DOUBLE PRECISION NOT NULL, "name" TEXT NOT NULL,
  "entries" JSONB NOT NULL, "expiresAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CharacterLoot_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CharacterLoot_characterId_fkey" FOREIGN KEY ("characterId") REFERENCES "Character"("id") ON DELETE CASCADE
);
CREATE INDEX "CharacterLoot_characterId_expiresAt_idx" ON "CharacterLoot"("characterId", "expiresAt");
