import { io, type Socket } from "socket.io-client";
import type { ChatMessage } from "./types";

export type MessageNotification = {
  chatId: number;
  messageId: number;
  senderId: number;
  preview: string;
  createdAt: string;
};

export const SOCKET_ACK_TIMEOUT_MS = 10_000;

export type EventAck<T> =
  | ({ ok: true } & T)
  | {
      ok: false;
      error: {
        code:
          "BAD_REQUEST" | "FORBIDDEN" | "NOT_FOUND" | "INTERNAL_SERVER_ERROR";
        message: string;
      };
    };

type ServerEvents = {
  new_message: (message: ChatMessage) => void;
  messages_read: (event: {
    chatId: number;
    userId: number;
    lastReadMessageId: number;
  }) => void;
  exception: (error: { code: "BAD_REQUEST"; message: string }) => void;
  user_online: (event: { userId: number }) => void;
  user_offline: (event: { userId: number; lastSeenAt: string }) => void;
  typing_start: (event: { chatId: number; userId: number }) => void;
  typing_stop: (event: { chatId: number; userId: number }) => void;
  message_notification: (event: MessageNotification) => void;
};

type ClientEvents = {
  join_chat: (
    event: { chatId: number },
    ack: (response: EventAck<{ chatId: number }>) => void,
  ) => void;
  send_message: (
    event: { chatId: number; content: string },
    ack: (response: EventAck<{ message: ChatMessage }>) => void,
  ) => void;
  read_messages: (
    event: { chatId: number; lastMessageId: number },
    ack: (
      response: EventAck<{ chatId: number; lastReadMessageId: number }>,
    ) => void,
  ) => void;
  leave_chat: (
    event: { chatId: number },
    ack: (response: EventAck<{ chatId: number }>) => void,
  ) => void;
  presence_heartbeat: () => void;
  typing_start: (event: { chatId: number }) => void;
  typing_stop: (event: { chatId: number }) => void;
};

export type RealtimeSocket = Socket<ServerEvents, ClientEvents>;

const CHAT_MESSAGE_EVENT = "swifttalk:chat-message";
const CHAT_REFRESH_EVENT = "swifttalk:refresh-chats";

export function notifyChatListMessage(message: ChatMessage) {
  window.dispatchEvent(
    new CustomEvent(CHAT_MESSAGE_EVENT, { detail: message }),
  );
}

export function subscribeToChatMessages(
  listener: (message: ChatMessage) => void,
) {
  const onMessage = (event: Event) =>
    listener((event as CustomEvent<ChatMessage>).detail);
  window.addEventListener(CHAT_MESSAGE_EVENT, onMessage);
  return () => window.removeEventListener(CHAT_MESSAGE_EVENT, onMessage);
}

export function notifyChatListRefresh() {
  window.dispatchEvent(new Event(CHAT_REFRESH_EVENT));
}

export function subscribeToChatListRefresh(listener: () => void) {
  window.addEventListener(CHAT_REFRESH_EVENT, listener);
  return () => window.removeEventListener(CHAT_REFRESH_EVENT, listener);
}

export class RealtimeError extends Error {
  constructor(
    message: string,
    readonly code: string,
  ) {
    super(message);
    this.name = "RealtimeError";
  }
}

export function createRealtimeSocket(): RealtimeSocket {
  const apiUrl = process.env.NEXT_PUBLIC_API_URL;
  if (!apiUrl) throw new Error("Realtime server URL is not configured.");
  return io(apiUrl, { withCredentials: true, autoConnect: false });
}

function emitAck<T, P extends object>(
  socket: RealtimeSocket,
  event: "join_chat" | "send_message" | "read_messages" | "leave_chat",
  payload: P,
): Promise<EventAck<T>> {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(
      () =>
        reject(
          new RealtimeError("Server did not confirm the request.", "TIMEOUT"),
        ),
      SOCKET_ACK_TIMEOUT_MS,
    );
    const callback = (response: EventAck<T>) => {
      clearTimeout(timeout);
      resolve(response);
    };
    if (event === "join_chat") {
      socket.emit(
        "join_chat",
        payload as { chatId: number },
        callback as Parameters<ClientEvents["join_chat"]>[1],
      );
    } else if (event === "send_message") {
      socket.emit(
        "send_message",
        payload as { chatId: number; content: string },
        callback as Parameters<ClientEvents["send_message"]>[1],
      );
    } else if (event === "read_messages") {
      socket.emit(
        "read_messages",
        payload as { chatId: number; lastMessageId: number },
        callback as Parameters<ClientEvents["read_messages"]>[1],
      );
    } else {
      socket.emit(
        "leave_chat",
        payload as { chatId: number },
        callback as Parameters<ClientEvents["leave_chat"]>[1],
      );
    }
  });
}

async function requireSuccess<T>(
  ack: Promise<EventAck<T>>,
): Promise<Extract<EventAck<T>, { ok: true }>> {
  const response = await ack;
  if (!response.ok)
    throw new RealtimeError(response.error.message, response.error.code);
  return response as Extract<EventAck<T>, { ok: true }>;
}

export async function joinChat(
  socket: RealtimeSocket,
  chatId: number,
): Promise<void> {
  await requireSuccess(emitAck(socket, "join_chat", { chatId }));
}

export async function leaveChat(
  socket: RealtimeSocket,
  chatId: number,
): Promise<void> {
  await requireSuccess(emitAck(socket, "leave_chat", { chatId }));
}

export async function sendMessage(
  socket: RealtimeSocket,
  chatId: number,
  content: string,
): Promise<ChatMessage> {
  const result = await requireSuccess(
    emitAck<{ message: ChatMessage }, { chatId: number; content: string }>(
      socket,
      "send_message",
      { chatId, content },
    ),
  );
  return result.message;
}

export async function readMessages(
  socket: RealtimeSocket,
  chatId: number,
  lastMessageId: number,
): Promise<number> {
  const result = await requireSuccess(
    emitAck<
      { chatId: number; lastReadMessageId: number },
      { chatId: number; lastMessageId: number }
    >(socket, "read_messages", { chatId, lastMessageId }),
  );
  return result.lastReadMessageId;
}
