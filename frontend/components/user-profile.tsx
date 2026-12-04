"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  apiFetch,
  createDirectChat,
  getCurrentUser,
  getUserChats,
} from "@/lib/api";
import type { CurrentUser, PublicUser } from "@/lib/types";
import { Avatar } from "@/components/private-image";

export function UserProfile({ username }: { username: string }) {
  const router = useRouter();
  const [user, setUser] = useState<PublicUser | null>(null);
  const [currentUser, setCurrentUser] = useState<CurrentUser | null>(null);
  const [authenticated, setAuthenticated] = useState<boolean | null>(null);
  const [error, setError] = useState("");
  const [openingChat, setOpeningChat] = useState(false);

  useEffect(() => {
    apiFetch<PublicUser>(`/users/${encodeURIComponent(username)}`)
      .then(setUser)
      .catch((reason) =>
        setError(
          reason instanceof Error && reason.message === "Unauthorized"
            ? "Войдите, чтобы открыть профиль пользователя."
            : reason instanceof Error
              ? reason.message
              : "Профиль недоступен.",
        ),
      );
    getCurrentUser()
      .then((account) => {
        setCurrentUser(account);
        setAuthenticated(true);
      })
      .catch(() => setAuthenticated(false));
  }, [username]);

  async function openChat() {
    if (!user) return;
    setOpeningChat(true);
    setError("");
    try {
      const chats = await getUserChats();
      const existing = chats.find((chat) => chat.peer?.id === user.id);
      if (existing) {
        router.push(`/chats/${existing.chatId}`);
        return;
      }

      try {
        const chat = await createDirectChat(
          user.id,
          user.name?.trim() || user.username,
        );
        router.push(`/chats/${chat.id}`);
      } catch (createError) {
        const refreshed = await getUserChats().catch(() => []);
        const createdByConcurrentRequest = refreshed.find(
          (chat) => chat.peer?.id === user.id,
        );
        if (createdByConcurrentRequest) {
          router.push(`/chats/${createdByConcurrentRequest.chatId}`);
          return;
        }
        throw createError;
      }
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : "Не удалось открыть чат.",
      );
    } finally {
      setOpeningChat(false);
    }
  }

  return (
    <section
      className="panel public-profile"
      aria-busy={user === null && !error}
    >
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {authenticated === false && !user && (
        <Link className="button-link public-profile-action" href="/login">
          Войти, чтобы открыть профиль
        </Link>
      )}
      {user ? (
        <>
          <div className="public-profile-identity">
            <Avatar
              className="public-profile-avatar"
              src={user.avatarUrl}
              fallback={(user.name || user.username).slice(0, 1).toUpperCase()}
              label={user.name || user.username}
            />
            <div className="public-profile-copy">
              <p className="eyebrow">Профиль пользователя</p>
              <h1>{user.name || user.username}</h1>
              <p className="public-profile-username">@{user.username}</p>
            </div>
          </div>
          {authenticated === false && (
            <Link className="button-link public-profile-action" href="/login">
              Войти, чтобы написать
            </Link>
          )}
          {authenticated && currentUser?.id !== user.id && (
            <button
              className="public-profile-action"
              onClick={openChat}
              disabled={openingChat}
            >
              {openingChat ? "Открываем…" : "Открыть чат"}
            </button>
          )}
        </>
      ) : !error ? (
        <p className="public-profile-loading">Загружаем профиль…</p>
      ) : null}
      <p className="public-profile-back">
        <Link href="/">← К поиску</Link>
      </p>
    </section>
  );
}
