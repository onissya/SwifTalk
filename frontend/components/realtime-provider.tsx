"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { getCurrentUser } from "@/lib/api";
import {
  createRealtimeSocket,
  joinChat as joinSocketChat,
  leaveChat as leaveSocketChat,
  readMessages as readSocketMessages,
  RealtimeError,
  sendMessage as sendSocketMessage,
  type RealtimeSocket,
} from "@/lib/realtime";
import type { ChatMessage, CurrentUser } from "@/lib/types";
import { PRESENCE_HEARTBEAT_INTERVAL_MS } from "@/lib/presence";

type PresenceEvent = { userId: number; sequence: number };

type RealtimeContextValue = {
  socket: RealtimeSocket | null;
  currentUser: CurrentUser | null;
  authenticated: boolean | null;
  connected: boolean;
  requiresLogin: boolean;
  activeChatId: number | null;
  connectionVersion: number;
  presenceEvent: PresenceEvent | null;
  setActiveChat: (chatId: number | null) => Promise<void>;
  sendMessage: (chatId: number, content: string) => Promise<ChatMessage>;
  readMessages: (chatId: number, lastMessageId: number) => Promise<number>;
};

const RealtimeContext = createContext<RealtimeContextValue | null>(null);

export function RealtimeProvider({ children }: { children: React.ReactNode }) {
  const [socket, setSocket] = useState<RealtimeSocket | null>(null);
  const [currentUser, setCurrentUser] = useState<CurrentUser | null>(null);
  const [authenticated, setAuthenticated] = useState<boolean | null>(null);
  const [connected, setConnected] = useState(false);
  const [requiresLogin, setRequiresLogin] = useState(false);
  const [activeChatId, setActiveChatId] = useState<number | null>(null);
  const [connectionVersion, setConnectionVersion] = useState(0);
  const [presenceEvent, setPresenceEvent] = useState<PresenceEvent | null>(null);
  const socketRef = useRef<RealtimeSocket | null>(null);
  const desiredChatId = useRef<number | null>(null);
  const joinedChatId = useRef<number | null>(null);
  const roomQueue = useRef<Promise<void>>(Promise.resolve());
  const eventSequence = useRef(0);

  const setActiveChat = useCallback((chatId: number | null) => {
    desiredChatId.current = chatId;
    const task = roomQueue.current.catch(() => undefined).then(async () => {
      const sharedSocket = socketRef.current;
      if (!sharedSocket?.connected) return;

      while (sharedSocket.connected) {
        const desired = desiredChatId.current;
        const joined = joinedChatId.current;
        if (joined === desired) {
          setActiveChatId(joined);
          return;
        }
        if (joined !== null) {
          await leaveSocketChat(sharedSocket, joined);
          joinedChatId.current = null;
          setActiveChatId(null);
        }
        if (!sharedSocket.connected) return;
        const next = desiredChatId.current;
        if (next === null) continue;
        await joinSocketChat(sharedSocket, next);
        joinedChatId.current = next;
        setActiveChatId(next);
      }
    });
    roomQueue.current = task;
    return task;
  }, []);

  useEffect(() => {
    let active = true;
    let heartbeatTimer: ReturnType<typeof setInterval> | undefined;
    let sharedSocket: RealtimeSocket | null = null;

    getCurrentUser()
      .then((user) => {
        if (!active) return;
        setCurrentUser(user);
        setAuthenticated(true);
        sharedSocket = createRealtimeSocket();
        socketRef.current = sharedSocket;
        setSocket(sharedSocket);

        const syncRoom = () => {
          void setActiveChat(desiredChatId.current).catch(() => undefined);
        };
        sharedSocket.on("connect", () => {
          if (!active) return;
          setConnected(true);
          setConnectionVersion((version) => version + 1);
          sharedSocket?.emit("presence_heartbeat");
          heartbeatTimer = setInterval(
            () => sharedSocket?.emit("presence_heartbeat"),
            PRESENCE_HEARTBEAT_INTERVAL_MS,
          );
          syncRoom();
        });
        sharedSocket.on("disconnect", () => {
          if (!active) return;
          if (heartbeatTimer) clearInterval(heartbeatTimer);
          heartbeatTimer = undefined;
          joinedChatId.current = null;
          setActiveChatId(null);
          setConnected(false);
        });
        sharedSocket.on("user_online", ({ userId }) => {
          setPresenceEvent({ userId, sequence: ++eventSequence.current });
        });
        sharedSocket.on("user_offline", ({ userId }) => {
          setPresenceEvent({ userId, sequence: ++eventSequence.current });
        });
        sharedSocket.on("connect_error", (error) => {
          if ((error as Error & { data?: { code?: string } }).data?.code === "UNAUTHORIZED") {
            sharedSocket?.disconnect();
            setConnected(false);
            setRequiresLogin(true);
          }
        });
        sharedSocket.on("disconnect", (reason) => {
          if (reason === "io server disconnect") setRequiresLogin(true);
        });
        sharedSocket.connect();
      })
      .catch(() => {
        if (active) setAuthenticated(false);
      });

    return () => {
      active = false;
      if (heartbeatTimer) clearInterval(heartbeatTimer);
      desiredChatId.current = null;
      joinedChatId.current = null;
      sharedSocket?.disconnect();
      if (socketRef.current === sharedSocket) socketRef.current = null;
    };
  }, [setActiveChat]);

  const value = useMemo<RealtimeContextValue>(
    () => ({
      socket,
      currentUser,
      authenticated,
      connected,
      requiresLogin,
      activeChatId,
      connectionVersion,
      presenceEvent,
      setActiveChat,
      sendMessage: (chatId, content) => {
        if (!socket?.connected) {
          throw new RealtimeError("Чат ещё не подключён.", "DISCONNECTED");
        }
        return sendSocketMessage(socket, chatId, content);
      },
      readMessages: (chatId, lastMessageId) => {
        if (!socket?.connected) {
          throw new RealtimeError("Чат ещё не подключён.", "DISCONNECTED");
        }
        return readSocketMessages(socket, chatId, lastMessageId);
      },
    }),
    [
      socket,
      currentUser,
      authenticated,
      connected,
      requiresLogin,
      activeChatId,
      connectionVersion,
      presenceEvent,
      setActiveChat,
    ],
  );

  return <RealtimeContext.Provider value={value}>{children}</RealtimeContext.Provider>;
}

export function useRealtime(): RealtimeContextValue {
  const value = useContext(RealtimeContext);
  if (!value) throw new Error("useRealtime must be used inside RealtimeProvider.");
  return value;
}
