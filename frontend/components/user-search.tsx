"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { apiFetch } from "@/lib/api";
import type { CurrentUser, PublicUser } from "@/lib/types";
import { Icon } from "@/components/icons";
import { Avatar } from "@/components/private-image";

export function UserSearch({ compact = false }: { compact?: boolean }) {
  const [query, setQuery] = useState("");
  const [users, setUsers] = useState<PublicUser[] | null>(null);
  const [error, setError] = useState("");
  const [authenticated, setAuthenticated] = useState<boolean | null>(null);
  const searchRequest = useRef(0);
  useEffect(() => {
    apiFetch<CurrentUser>("/auth/me")
      .then(() => setAuthenticated(true))
      .catch(() => setAuthenticated(false));
  }, []);
  async function search(event: React.FormEvent) {
    event.preventDefault();
    const requestId = ++searchRequest.current;
    const searchTerm = query.trim();
    if (searchTerm.length < 2) {
      setError("Введите не менее двух символов для поиска.");
      setUsers(null);
      return;
    }
    setError("");
    setUsers(null);
    try {
      const results = await apiFetch<PublicUser[]>(
        `/users/search?q=${encodeURIComponent(searchTerm)}`,
      );
      if (requestId === searchRequest.current) setUsers(results);
    } catch (reason) {
      if (requestId !== searchRequest.current) return;
      setError(
        reason instanceof TypeError
          ? "Не удалось связаться с сервером. Проверьте подключение и попробуйте снова."
          : reason instanceof Error
            ? reason.message
            : "Поиск не выполнен.",
      );
    }
  }
  if (authenticated === null)
    return (
      <section className={compact ? "search-box" : "panel"}>
        Проверяем вход…
      </section>
    );
  if (!authenticated)
    return (
      <section className={compact ? "search-box" : "panel"}>
        <h2>Поиск собеседника</h2>
        <p>Войдите, чтобы искать пользователей.</p>
        <Link href="/login">Войти</Link>
      </section>
    );
  return (
    <section className={compact ? "search-box" : "panel"}>
      {!compact && <h2>Найти пользователя</h2>}
      <form className="search-row" onSubmit={search}>
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Поиск"
          maxLength={33}
          aria-label="Поиск по username"
        />
        <button type="submit" aria-label="Найти пользователей">
          <Icon name="search" />
        </button>
      </form>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {users?.length ? (
        <ul className="user-list">
          {users.map((user) => (
            <li key={user.id}>
              <Link href={`/users/${encodeURIComponent(user.username)}`}>
                <span className="user-result">
                  <Avatar
                    className="user-search-avatar"
                    src={user.avatarUrl}
                    fallback={(user.name || user.username)
                      .slice(0, 1)
                      .toUpperCase()}
                    label={user.name || user.username}
                  />
                  <span className="user-result-copy">
                    <strong>{user.name || user.username}</strong>
                    <small>@{user.username}</small>
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : users !== null ? (
        <p className="search-empty" role="status">
          Пользователи не найдены. Проверьте username и попробуйте снова.
        </p>
      ) : null}
    </section>
  );
}
