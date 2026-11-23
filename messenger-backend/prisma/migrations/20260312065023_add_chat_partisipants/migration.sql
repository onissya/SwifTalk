-- CreateTable
CREATE TABLE "ChatParticipants" (
    "UserId" INTEGER NOT NULL,
    "ChatId" INTEGER NOT NULL,
    "lastReadMessageId" INTEGER,

    CONSTRAINT "ChatParticipants_pkey" PRIMARY KEY ("UserId","ChatId")
);

-- Copy existing implicit many-to-many relations before removing the old table.
INSERT INTO "ChatParticipants" ("UserId", "ChatId")
SELECT "B", "A" FROM "_ChatToUser";

-- DropForeignKey
ALTER TABLE "_ChatToUser" DROP CONSTRAINT "_ChatToUser_A_fkey";

-- DropForeignKey
ALTER TABLE "_ChatToUser" DROP CONSTRAINT "_ChatToUser_B_fkey";

-- DropTable
DROP TABLE "_ChatToUser";

-- AddForeignKey
ALTER TABLE "ChatParticipants" ADD CONSTRAINT "ChatParticipants_UserId_fkey" FOREIGN KEY ("UserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChatParticipants" ADD CONSTRAINT "ChatParticipants_ChatId_fkey" FOREIGN KEY ("ChatId") REFERENCES "Chat"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
