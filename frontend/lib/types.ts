export type Theme = "LIGHT" | "DARK";
export type PublicUser = {
  id: number;
  username: string;
  name: string | null;
  avatarUrl: string | null;
};
export type CurrentUser = PublicUser & {
  email: string;
  theme: Theme;
  notificationsEnabled: boolean;
};

export type PeerPresence = {
  status: "online" | "offline" | "unknown";
  lastSeenAt: string | null;
};

export type ChatSummary = {
  chatId: number;
  kind: "DIRECT" | "FAVORITES";
  peer: (PublicUser & { presence: PeerPresence }) | null;
  peerLastReadMessageId: number | null;
  lastMessage: string | null;
  lastMessageAt: string | null;
  unreadMessages: number;
};

export type ChatMessage = {
  id: number;
  chatId: number;
  senderId: number;
  content: string;
  createdAt: string;
  attachment: AttachmentSummary | null;
};

export type AttachmentSummary = {
  id: number;
  mimeType: "image/jpeg" | "image/png" | "image/webp";
  sizeBytes: number;
};

export type ChatReadState = {
  userId: number;
  chatId: number;
  lastReadMessageId: number;
};
