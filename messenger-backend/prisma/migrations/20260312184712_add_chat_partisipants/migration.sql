-- Rename columns and constraints without dropping participant data.
ALTER TABLE "ChatParticipants" RENAME COLUMN "UserId" TO "userId";
ALTER TABLE "ChatParticipants" RENAME COLUMN "ChatId" TO "chatId";
ALTER TABLE "ChatParticipants" RENAME CONSTRAINT "ChatParticipants_UserId_fkey" TO "ChatParticipants_userId_fkey";
ALTER TABLE "ChatParticipants" RENAME CONSTRAINT "ChatParticipants_ChatId_fkey" TO "ChatParticipants_chatId_fkey";
