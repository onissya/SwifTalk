ALTER TABLE "Chat" ADD COLUMN "favoriteOwnerId" INTEGER;

CREATE UNIQUE INDEX "Chat_favoriteOwnerId_key" ON "Chat"("favoriteOwnerId");

ALTER TABLE "Chat" ADD CONSTRAINT "Chat_favoriteOwnerId_fkey"
FOREIGN KEY ("favoriteOwnerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
