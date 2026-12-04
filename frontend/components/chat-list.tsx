"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { createFavoriteChat, getUserChats } from "@/lib/api";
import {
  subscribeToChatListRefresh,
  subscribeToChatMessages,
} from "@/lib/realtime";
import { useRealtime } from "@/components/realtime-provider";
import { formatPresence } from "@/lib/presence";
import type { ChatMessage, ChatSummary } from "@/lib/types";
import { Avatar } from "@/components/private-image";

function sortChats(chats: ChatSummary[]) {
  return [...chats].sort(
    (a, b) =>
      Number(b.kind === "FAVORITES") - Number(a.kind === "FAVORITES") ||
      (Date.parse(b.lastMessageAt ?? "") || 0) -
        (Date.parse(a.lastMessageAt ?? "") || 0),
  );
}

function applyMessage(chats: ChatSummary[], message: ChatMessage) {
  return sortChats(
    chats.map((chat) =>
      chat.chatId === message.chatId
        ? {
            ...chat,
            lastMessage: message.attachment ? "Фото" : message.content,
            lastMessageAt: message.createdAt,
            unreadMessages: 0,
          }
        : chat,
    ),
  );
}

export function ChatList() {
  const pathname = usePathname();
  const { authenticated, connectionVersion, presenceEvent } = useRealtime();
  const [chats, setChats] = useState<ChatSummary[]>([]);
  const [error, setError] = useState("");
  const loaded = useRef(false);
  const pendingMessages = useRef<ChatMessage[]>([]);
  const requestVersion = useRef(0);
  const lastPresenceSequence = useRef(0);

  const refreshChats = useCallback(async () => {
    const version = ++requestVersion.current;
    try {
      const items = await getUserChats();
      if (version !== requestVersion.current) return;
      loaded.current = true;
      setChats(sortChats(pendingMessages.current.reduce(applyMessage, items)));
      pendingMessages.current = [];
      setError("");
    } catch (reason) {
      if (version !== requestVersion.current) return;
      setError(
        reason instanceof Error ? reason.message : "Не удалось загрузить чаты.",
      );
    }
  }, []);

  useEffect(() => {
    if (authenticated === true) {
      void createFavoriteChat()
        .then(refreshChats)
        .catch((reason) => {
          setError(
            reason instanceof Error
              ? reason.message
              : "Не удалось создать Избранное.",
          );
        });
    }
    if (authenticated === false) {
      loaded.current = true;
    }
  }, [authenticated, refreshChats]);

  useEffect(() => {
    if (connectionVersion > 0) void refreshChats();
  }, [connectionVersion, refreshChats]);

  useEffect(() => {
    if (
      presenceEvent &&
      presenceEvent.sequence > lastPresenceSequence.current &&
      chats.some((chat) => chat.peer?.id === presenceEvent.userId)
    ) {
      lastPresenceSequence.current = presenceEvent.sequence;
      void refreshChats();
    }
  }, [chats, presenceEvent, refreshChats]);

  useEffect(
    () =>
      subscribeToChatMessages((message) => {
        if (!loaded.current) pendingMessages.current.push(message);
        setChats((current) => applyMessage(current, message));
      }),
    [],
  );

  useEffect(
    () => subscribeToChatListRefresh(() => void refreshChats()),
    [refreshChats],
  );

  if (authenticated === null)
    return <section className="sidebar-state">Загружаем чаты…</section>;
  if (!authenticated)
    return (
      <section className="sidebar-state">
        <h2>Мои чаты</h2>
        <p>Войдите, чтобы открыть список чатов.</p>
        <Link className="button-link" href="/login">
          Войти
        </Link>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
      </section>
    );

  return (
    <section className="chat-list-panel" aria-label="Список чатов">
      <h2>Все чаты</h2>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {chats.length === 0 ? (
        <p>Пока нет чатов. Найдите собеседника и напишите ему.</p>
      ) : (
        <ul className="chat-list">
          {chats.map((chat) => (
            <li key={chat.chatId}>
              <Link
                href={`/chats/${chat.chatId}`}
                className={`chat-list-row${pathname === `/chats/${chat.chatId}` ? " selected" : ""}`}
                aria-current={
                  pathname === `/chats/${chat.chatId}` ? "page" : undefined
                }
              >
                <Avatar
                  className="chat-avatar"
                  src={chat.peer?.avatarUrl ?? null}
                  fallback={
                    chat.kind === "FAVORITES"
                      ? "★"
                      : (chat.peer?.name || chat.peer?.username || "?")
                          .slice(0, 1)
                          .toUpperCase()
                  }
                  label={
                    chat.kind === "FAVORITES"
                      ? "Избранное"
                      : chat.peer?.name || chat.peer?.username || "Пользователь"
                  }
                />
                <span className="chat-list-copy">
                  <strong>
                    {chat.kind === "FAVORITES"
                      ? "Избранное"
                      : chat.peer?.name || chat.peer?.username}
                  </strong>
                  {chat.kind === "DIRECT" && chat.peer && (
                    <>
                      <span>@{chat.peer.username}</span>
                      <span
                        className={`peer-presence${chat.peer.presence.status === "online" ? " is-online" : ""}`}
                      >
                        <span aria-hidden="true" />
                        {formatPresence(chat.peer.presence)}
                      </span>
                    </>
                  )}
                  <span className="chat-preview">
                    {chat.lastMessage || "Начните разговор"}
                  </span>
                </span>
                <span className="chat-list-meta">
                  {chat.lastMessageAt && (
                    <time dateTime={chat.lastMessageAt}>
                      {new Intl.DateTimeFormat(undefined, {
                        dateStyle: "short",
                        timeStyle: "short",
                      }).format(new Date(chat.lastMessageAt))}
                    </time>
                  )}
                  {chat.unreadMessages > 0 && (
                    <span className="unread-badge">{chat.unreadMessages}</span>
                  )}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
