/*
  Warnings:

  - The primary key for the `ChatParticipants` table will be changed. If it partially fails, the table could be left without primary key constraint.
  - You are about to drop the column `ChatId` on the `ChatParticipants` table. All the data in the column will be lost.
  - You are about to drop the column `UserId` on the `ChatParticipants` table. All the data in the column will be lost.
  - Added the required column `chatId` to the `ChatParticipants` table without a default value. This is not possible if the table is not empty.
  - Added the required column `userId` to the `ChatParticipants` table without a default value. This is not possible if the table is not empty.

*/
-- DropForeignKey
ALTER TABLE "ChatParticipants" DROP CONSTRAINT "ChatParticipants_ChatId_fkey";

-- DropForeignKey
ALTER TABLE "ChatParticipants" DROP CONSTRAINT "ChatParticipants_UserId_fkey";

-- AlterTable
ALTER TABLE "ChatParticipants" DROP CONSTRAINT "ChatParticipants_pkey",
DROP COLUMN "ChatId",
DROP COLUMN "UserId",
ADD COLUMN     "chatId" INTEGER NOT NULL,
ADD COLUMN     "userId" INTEGER NOT NULL,
ADD CONSTRAINT "ChatParticipants_pkey" PRIMARY KEY ("userId", "chatId");

-- AddForeignKey
ALTER TABLE "ChatParticipants" ADD CONSTRAINT "ChatParticipants_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChatParticipants" ADD CONSTRAINT "ChatParticipants_chatId_fkey" FOREIGN KEY ("chatId") REFERENCES "Chat"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
