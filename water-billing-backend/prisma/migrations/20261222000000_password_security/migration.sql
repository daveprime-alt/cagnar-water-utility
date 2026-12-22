ALTER TABLE "User"
ADD COLUMN "passwordResetRequired" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "passwordVersion" INTEGER NOT NULL DEFAULT 0;

UPDATE "User"
SET "passwordResetRequired" = true
WHERE "passwordHash" IS NOT NULL;
