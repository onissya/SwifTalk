"use client";

import Link from "next/link";
import {
  ChangeEvent,
  FormEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { getChatMessages, getUserChats, uploadChatImage } from "@/lib/api";
import { RealtimeError, notifyChatListMessage } from "@/lib/realtime";
import type { ChatMessage, ChatSummary } from "@/lib/types";
import { Icon } from "@/components/icons";
import { useRealtime } from "@/components/realtime-provider";
import { formatPresence } from "@/lib/presence";
import { AttachmentImage, Avatar } from "@/components/private-image";

const PAGE_SIZE = 20;

function compareMessages(a: ChatMessage, b: ChatMessage) {
  return Date.parse(a.createdAt) - Date.parse(b.createdAt) || a.id - b.id;
}

function mergeMessages(current: ChatMessage[], incoming: ChatMessage[]) {
  const byId = new Map(current.map((message) => [message.id, message]));
  for (const message of incoming) byId.set(message.id, message);
  return [...byId.values()].sort(compareMessages);
}

async function getHistoryThrough(
  chatId: number,
  knownMessageId?: number,
): Promise<ChatMessage[]> {
  let page = await getChatMessages(chatId, PAGE_SIZE);
  const recovered = [...page];
  while (
    page.length === PAGE_SIZE &&
    (knownMessageId === undefined ||
      !recovered.some((message) => message.id === knownMessageId))
  ) {
    page = await getChatMessages(chatId, PAGE_SIZE, page[page.length - 1].id);
    recovered.push(...page);
  }
  return recovered;
}

function formatMessageTime(value: string) {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "short",
    timeStyle: "short",
  }).format(new Date(value));
}

export function ChatView({ chatId: rawChatId }: { chatId: string }) {
  const chatId = Number(rawChatId);
  const validChatId = Number.isSafeInteger(chatId) && chatId > 0;
  const {
    socket,
    currentUser,
    authenticated,
    connected,
    requiresLogin,
    activeChatId,
    connectionVersion,
    presenceEvent,
    typingUserIds,
    setActiveChat,
    startTyping,
    stopTyping,
    sendMessage,
    readMessages,
  } = useRealtime();
  const [chat, setChat] = useState<ChatSummary | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [hasOlder, setHasOlder] = useState(false);
  const [sending, setSending] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [error, setError] = useState("");
  const messagesRef = useRef<ChatMessage[]>([]);
  const historyRef = useRef<HTMLDivElement>(null);
  const latestRenderedIdRef = useRef<number | null>(null);
  const stickToBottomRef = useRef(true);
  const peerReadRef = useRef<number | null>(null);
  const needsRecovery = useRef(true);
  const typingStopTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const typingActive = useRef(false);
  const imageInput = useRef<HTMLInputElement>(null);

  useEffect(
    () => () => {
      if (typingStopTimer.current) clearTimeout(typingStopTimer.current);
      if (typingActive.current) stopTyping(chatId);
    },
    [chatId, stopTyping],
  );

  const replaceMessages = useCallback(
    (update: (current: ChatMessage[]) => ChatMessage[]) => {
      setMessages((current) => {
        const next = update(current);
        messagesRef.current = next;
        return next;
      });
    },
    [],
  );

  useEffect(() => {
    if (!validChatId) return;
    if (authenticated !== true || !currentUser) {
      return;
    }
    let active = true;
    async function load() {
      try {
        const [chats, page] = await Promise.all([
          getUserChats(),
          getChatMessages(chatId, PAGE_SIZE),
        ]);
        if (!active) return;
        const found = chats.find((item) => item.chatId === chatId);
        if (!found) {
          setError("Чат не найден или у вас нет к нему доступа.");
          return;
        }
        setChat(found);
        peerReadRef.current = found.peerLastReadMessageId;
        const loaded = page.slice().sort(compareMessages);
        messagesRef.current = loaded;
        setMessages(loaded);
        setHasOlder(page.length === PAGE_SIZE);
      } catch (reason) {
        if (active)
          setError(
            reason instanceof Error
              ? reason.message
              : "Не удалось открыть чат.",
          );
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [authenticated, chatId, currentUser, validChatId]);

  useEffect(() => {
    const latest = messages.at(-1);
    if (!latest) return;

    const previousLatestId = latestRenderedIdRef.current;
    latestRenderedIdRef.current = latest.id;
    if (previousLatestId !== null && latest.id <= previousLatestId) return;

    const history = historyRef.current;
    if (!history || (previousLatestId !== null && !stickToBottomRef.current))
      return;
    history.scrollTop = history.scrollHeight;
    stickToBottomRef.current = true;
  }, [messages]);

  async function loadOlder() {
    const oldest = messagesRef.current[0];
    if (!oldest || loadingOlder) return;
    setLoadingOlder(true);
    setError("");
    try {
      const older = await getChatMessages(chatId, PAGE_SIZE, oldest.id);
      replaceMessages((current) => mergeMessages(current, older));
      setHasOlder(older.length === PAGE_SIZE);
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Не удалось загрузить сообщения.",
      );
    } finally {
      setLoadingOlder(false);
    }
  }

  const refreshChatSummary = useCallback(async () => {
    const summaries = await getUserChats();
    const latest = summaries.find((item) => item.chatId === chatId);
    if (!latest) return;
    setChat(latest);
    peerReadRef.current = latest.peerLastReadMessageId;
  }, [chatId]);

  const lastConnectionVersion = useRef(0);
  useEffect(() => {
    if (
      !connectionVersion ||
      connectionVersion <= lastConnectionVersion.current ||
      !chat
    )
      return;
    lastConnectionVersion.current = connectionVersion;
    void refreshChatSummary().catch(() => undefined);
  }, [chat, connectionVersion, refreshChatSummary]);

  const lastPresenceSequence = useRef(0);
  useEffect(() => {
    if (
      !presenceEvent ||
      presenceEvent.sequence <= lastPresenceSequence.current ||
      presenceEvent.userId !== chat?.peer?.id
    )
      return;
    lastPresenceSequence.current = presenceEvent.sequence;
    void refreshChatSummary().catch(() => undefined);
  }, [chat?.peer?.id, presenceEvent, refreshChatSummary]);

  const chatKind = chat?.kind;
  const chatPeerId = chat?.peer?.id;

  useEffect(() => {
    if (!socket || loading || !chatKind || !connected) {
      if (!connected) needsRecovery.current = true;
      return;
    }
    let active = true;
    void setActiveChat(chatId)
      .then(async () => {
        if (!active) return;
        if (needsRecovery.current) {
          const knownLatest = messagesRef.current.at(-1)?.id;
          const recovered = await getHistoryThrough(chatId, knownLatest);
          if (!active) return;
          replaceMessages((current) => mergeMessages(current, recovered));
          const latestRecovered = recovered
            .slice()
            .sort(compareMessages)
            .at(-1);
          if (latestRecovered) notifyChatListMessage(latestRecovered);
          setHasOlder(recovered.length >= PAGE_SIZE);
          needsRecovery.current = false;
        }
        const latest = messagesRef.current.at(-1);
        if (
          chatKind === "DIRECT" &&
          latest &&
          document.visibilityState === "visible"
        ) {
          await readMessages(chatId, latest.id).catch(() => undefined);
        }
      })
      .catch((reason) => {
        if (active)
          setError(
            reason instanceof Error
              ? reason.message
              : "Не удалось подключиться к чату.",
          );
      });
    return () => {
      active = false;
      void setActiveChat(null).catch(() => undefined);
    };
  }, [
    chatKind,
    chatId,
    connected,
    loading,
    readMessages,
    replaceMessages,
    setActiveChat,
    socket,
  ]);

  useEffect(() => {
    if (!socket || !chatKind) return;
    const onMessage = (message: ChatMessage) => {
      if (message.chatId !== chatId) return;
      replaceMessages((current) => mergeMessages(current, [message]));
      notifyChatListMessage(message);
      if (
        chatKind === "DIRECT" &&
        connected &&
        activeChatId === chatId &&
        document.visibilityState === "visible"
      ) {
        void readMessages(chatId, message.id).catch(() => undefined);
      }
    };
    const onRead = ({
      chatId: eventChatId,
      userId,
      lastReadMessageId,
    }: {
      chatId: number;
      userId: number;
      lastReadMessageId: number;
    }) => {
      if (eventChatId !== chatId || userId !== chatPeerId) return;
      peerReadRef.current = Math.max(
        peerReadRef.current ?? 0,
        lastReadMessageId,
      );
      setChat((current) =>
        current
          ? { ...current, peerLastReadMessageId: peerReadRef.current }
          : current,
      );
    };
    const onException = (reason: { message: string }) =>
      setError(reason.message);
    socket.on("new_message", onMessage);
    socket.on("messages_read", onRead);
    socket.on("exception", onException);
    const onVisibilityChange = () => {
      const latest = messagesRef.current.at(-1);
      if (
        chatKind === "DIRECT" &&
        document.visibilityState === "visible" &&
        latest &&
        connected &&
        activeChatId === chatId
      ) {
        void readMessages(chatId, latest.id).catch(() => undefined);
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      socket.off("new_message", onMessage);
      socket.off("messages_read", onRead);
      socket.off("exception", onException);
    };
  }, [
    activeChatId,
    chatKind,
    chatPeerId,
    chatId,
    connected,
    readMessages,
    replaceMessages,
    socket,
  ]);

  async function submitMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending || !draft.trim() || draft.length > 4000) return;
    const content = draft;
    if (typingStopTimer.current) clearTimeout(typingStopTimer.current);
    typingActive.current = false;
    stopTyping(chatId);
    const knownLatestId = messagesRef.current.at(-1)?.id;
    setSending(true);
    setError("");
    try {
      if (!socket)
        throw new RealtimeError("Чат ещё не подключён.", "DISCONNECTED");
      if (!socket.connected) {
        socket.connect();
        await new Promise<void>((resolve, reject) => {
          const timer = setTimeout(
            () =>
              reject(
                new RealtimeError(
                  "Не удалось подключиться к серверу.",
                  "TIMEOUT",
                ),
              ),
            10_000,
          );
          socket.once("connect", () => {
            clearTimeout(timer);
            resolve();
          });
          socket.once("connect_error", () => {
            clearTimeout(timer);
            reject(
              new RealtimeError(
                "Не удалось подключиться к серверу.",
                "UNAUTHORIZED",
              ),
            );
          });
        });
      }
      await setActiveChat(chatId);
      const sent = await sendMessage(chatId, content);
      replaceMessages((current) => mergeMessages(current, [sent]));
      notifyChatListMessage(sent);
      setHasOlder((value) => value || messagesRef.current.length >= PAGE_SIZE);
      setDraft("");
      await readMessages(chatId, sent.id).catch(() => undefined);
    } catch (reason) {
      if (
        reason instanceof RealtimeError &&
        (reason.code === "TIMEOUT" || reason.code === "INTERNAL_SERVER_ERROR")
      ) {
        try {
          const recovered = await getHistoryThrough(chatId, knownLatestId);
          replaceMessages((current) => mergeMessages(current, recovered));
          const latestRecovered = recovered
            .slice()
            .sort(compareMessages)
            .at(-1);
          if (latestRecovered) notifyChatListMessage(latestRecovered);
          const persisted = recovered.find(
            (message) =>
              message.senderId === currentUser?.id &&
              message.content === content &&
              (knownLatestId === undefined || message.id > knownLatestId),
          );
          if (persisted) {
            setDraft("");
            setError(
              "Сообщение отправлено, но подтверждение соединения потеряно.",
            );
            return;
          }
        } catch {
          // Keep the draft; retry is manual because server persistence is uncertain.
        }
      }
      setError(
        reason instanceof Error
          ? reason.message
          : "Не удалось отправить сообщение.",
      );
    } finally {
      setSending(false);
    }
  }

  async function uploadImage(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    if (file.size > 10_000_000) {
      setError("Фото не должно превышать 10 МБ.");
      return;
    }
    setUploadingImage(true);
    setError("");
    try {
      const sent = await uploadChatImage(chatId, file);
      replaceMessages((current) => mergeMessages(current, [sent]));
      notifyChatListMessage(sent);
      setHasOlder((value) => value || messagesRef.current.length >= PAGE_SIZE);
      await readMessages(chatId, sent.id).catch(() => undefined);
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : "Не удалось отправить фото.",
      );
    } finally {
      setUploadingImage(false);
    }
  }

  if (!validChatId)
    return (
      <section className="panel">
        <p className="error" role="alert">
          Некорректный номер чата.
        </p>
        <Link href="/chats">Вернуться к чатам</Link>
      </section>
    );
  if (authenticated === false)
    return (
      <section className="panel">
        <p className="error" role="alert">
          Войдите, чтобы открыть чат.
        </p>
        <Link href="/login">Перейти ко входу</Link>
      </section>
    );
  if (loading) return <section className="panel">Загружаем переписку…</section>;
  if (error && !chat)
    return (
      <section className="panel">
        <p className="error" role="alert">
          {error}
        </p>
        <Link href="/chats">Вернуться к чатам</Link>
      </section>
    );
  if (!chat || !currentUser) return null;
  const connection = connected
    ? "connected"
    : connectionVersion > 0
      ? "disconnected"
      : "connecting";

  return (
    <section className="conversation-view">
      <header className="conversation-header">
        <Link className="mobile-back" href="/chats" aria-label="Назад к чатам">
          ←
        </Link>
        <Avatar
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
        <div className="conversation-peer">
          {chat.kind === "DIRECT" && chat.peer ? (
            <Link
              className="conversation-peer-name"
              href={`/users/${encodeURIComponent(chat.peer.username)}`}
            >
              <strong>{chat.peer.name || chat.peer.username}</strong>
            </Link>
          ) : (
            <strong className="conversation-peer-name">Избранное</strong>
          )}
          {chat.kind === "DIRECT" && chat.peer && (
            <>
              <span className="conversation-peer-username">
                @{chat.peer.username}
              </span>
              <span
                className={`peer-presence${chat.peer.presence.status === "online" ? " is-online" : ""}`}
              >
                <span aria-hidden="true" />
                {typingUserIds.length > 0 ? (
                  <span role="status">Печатает…</span>
                ) : (
                  formatPresence(chat.peer.presence)
                )}
              </span>
            </>
          )}
        </div>
        <span
          className={`connection-state connection-${connection}`}
          role="status"
          aria-label={`Состояние соединения с сервером: ${connection === "connected" ? "связь активна" : connection === "connecting" ? "подключаемся" : "восстанавливаем соединение"}`}
        >
          <span className="connection-indicator" aria-hidden="true" />
          {connection === "connected"
            ? "Сервер подключён"
            : connection === "connecting"
              ? "Подключение…"
              : "Переподключение…"}
        </span>
      </header>
      {error && (
        <div className="error" role="alert">
          <span>{error}</span>{" "}
          {requiresLogin && <Link href="/login">Войти снова</Link>}
        </div>
      )}
      <div
        ref={historyRef}
        className="message-history"
        aria-live="polite"
        onScroll={(event) => {
          const history = event.currentTarget;
          stickToBottomRef.current =
            history.scrollHeight - history.clientHeight - history.scrollTop <=
            80;
        }}
      >
        {hasOlder && (
          <button
            className="secondary load-older"
            onClick={loadOlder}
            disabled={loadingOlder}
          >
            {loadingOlder ? "Загружаем…" : "Загрузить предыдущие сообщения"}
          </button>
        )}
        {messages.length === 0 ? (
          <p className="empty-chat">
            История пока пуста. Отправьте первое сообщение.
          </p>
        ) : (
          messages.map((message) => {
            const own = message.senderId === currentUser.id;
            const read =
              chat.kind === "DIRECT" &&
              own &&
              chat.peerLastReadMessageId !== null &&
              message.id <= chat.peerLastReadMessageId;
            return (
              <article
                className={`message ${own ? "message-own" : "message-peer"}`}
                key={message.id}
              >
                {message.content && <p>{message.content}</p>}
                {message.attachment && (
                  <AttachmentImage
                    src={`/messages/attachments/${message.attachment.id}`}
                  />
                )}
                <time dateTime={message.createdAt}>
                  {formatMessageTime(message.createdAt)}
                  {own && (
                    <span className="message-receipt">
                      {" "}
                      · {read ? "Прочитано" : "Отправлено"}
                    </span>
                  )}
                </time>
              </article>
            );
          })
        )}
      </div>
      <form className="message-form" onSubmit={submitMessage}>
        <input
          ref={imageInput}
          className="sr-only"
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={uploadImage}
          aria-label="Выбрать фото"
        />
        <button
          type="button"
          className="attach-image-button"
          aria-label="Прикрепить фото"
          onClick={() => imageInput.current?.click()}
          disabled={sending || uploadingImage}
        >
          <Icon name="attach" />
        </button>
        <label className="sr-only" htmlFor="message-draft">
          Сообщение
        </label>
        <textarea
          id="message-draft"
          value={draft}
          onChange={(event) => {
            const nextDraft = event.target.value;
            setDraft(nextDraft);
            if (nextDraft.trim()) {
              typingActive.current = true;
              startTyping(chatId);
              if (typingStopTimer.current)
                clearTimeout(typingStopTimer.current);
              typingStopTimer.current = setTimeout(() => {
                typingActive.current = false;
                stopTyping(chatId);
              }, 1_500);
            } else {
              if (typingStopTimer.current)
                clearTimeout(typingStopTimer.current);
              typingActive.current = false;
              stopTyping(chatId);
            }
          }}
          maxLength={4000}
          rows={2}
          placeholder="Сообщение…"
        />
        <button
          aria-label="Отправить сообщение"
          disabled={
            sending || uploadingImage || !draft.trim() || draft.length > 4000
          }
        >
          {sending || uploadingImage ? "Отправляем…" : <Icon name="send" />}
        </button>
      </form>
    </section>
  );
}
