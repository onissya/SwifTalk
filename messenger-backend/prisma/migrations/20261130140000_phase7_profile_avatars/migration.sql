ALTER TABLE "User"
ADD COLUMN "avatarStorageKey" TEXT,
ADD COLUMN "avatarMimeType" TEXT,
ADD COLUMN "avatarSizeBytes" INTEGER;

CREATE UNIQUE INDEX "User_avatarStorageKey_key" ON "User"("avatarStorageKey");
