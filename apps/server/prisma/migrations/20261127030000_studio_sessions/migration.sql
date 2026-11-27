CREATE TYPE "SessionScope" AS ENUM ('GAME', 'STUDIO');

ALTER TABLE "Session"
    ADD COLUMN "scope" "SessionScope" NOT NULL DEFAULT 'GAME';
