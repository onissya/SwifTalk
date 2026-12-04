"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { apiFetch } from "@/lib/api";
import type { CurrentUser } from "@/lib/types";
import { useTheme } from "./theme-provider";
import { Avatar } from "@/components/private-image";

type AccountSettingsFormProps = {
  initialUser?: CurrentUser;
  variant?: "page" | "profile";
  onUserChange?: (user: CurrentUser) => void;
};

export function AccountSettingsForm({
  initialUser,
  variant = "page",
  onUserChange,
}: AccountSettingsFormProps) {
  const router = useRouter();
  const [user, setUser] = useState<CurrentUser | null>(initialUser ?? null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const { setTheme } = useTheme();

  useEffect(() => {
    if (initialUser) {
      setTheme(initialUser.theme);
      return;
    }

    let active = true;
    apiFetch<CurrentUser>("/auth/me")
      .then((current) => {
        if (!active) return;
        setUser(current);
        setTheme(current.theme);
      })
      .catch(() => {
        if (active) setError("Войдите, чтобы открыть настройки аккаунта.");
      });

    return () => {
      active = false;
    };
  }, [initialUser, setTheme]);

  async function save(data: Partial<CurrentUser>) {
    setSaving(true);
    setError("");
    try {
      const updated = await apiFetch<CurrentUser>("/users/me", {
        method: "PATCH",
        body: JSON.stringify(data),
      });
      setUser(updated);
      onUserChange?.(updated);
      setTheme(updated.theme);
      setError("Сохранено.");
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Не удалось сохранить настройки.",
      );
    } finally {
      setSaving(false);
    }
  }

  async function logout() {
    setSaving(true);
    setError("");
    try {
      await apiFetch("/auth/logout", { method: "POST" });
      setTheme("LIGHT");
      router.push("/login");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Не удалось выйти.");
    } finally {
      setSaving(false);
    }
  }

  if (!user) {
    return (
      <section className="panel account-settings-state">
        {error || "Загружаем аккаунт…"}
        {error && (
          <p>
            <Link href="/login">Перейти ко входу</Link>
          </p>
        )}
      </section>
    );
  }

  return (
    <section
      className={`account-settings${variant === "profile" ? " account-settings-profile" : " account-settings-page panel"}`}
      aria-label="Настройки аккаунта"
    >
      {variant === "page" && (
        <header className="account-identity">
          <Avatar
            className="account-avatar"
            src={user.avatarUrl}
            fallback={(user.name || user.username).slice(0, 1).toUpperCase()}
            label={user.name || user.username}
          />
          <div className="account-identity-copy">
            <h1>Мой аккаунт</h1>
            <strong>{user.name || user.username}</strong>
            <span>@{user.username}</span>
            <span>{user.email}</span>
          </div>
        </header>
      )}

      {variant === "page" && (
        <label className="account-name-field">
          Имя
          <input
            key={user.name ?? ""}
            defaultValue={user.name ?? ""}
            maxLength={80}
            disabled={saving}
            onBlur={(event) => {
              const value = event.target.value.trim();
              if (value !== (user.name ?? "")) {
                void save({ name: value || null });
              }
            }}
          />
        </label>
      )}

      <label className="account-theme-field">
        Тема
        <select
          value={user.theme}
          disabled={saving}
          onChange={(event) =>
            void save({ theme: event.target.value as CurrentUser["theme"] })
          }
        >
          <option value="LIGHT">Светлая</option>
          <option value="DARK">Тёмная</option>
        </select>
      </label>

      <label className="check account-notifications-field">
        <input
          type="checkbox"
          checked={user.notificationsEnabled}
          disabled={saving}
          onChange={(event) =>
            void save({ notificationsEnabled: event.target.checked })
          }
        />
        Уведомления внутри приложения
      </label>

      {error && (
        <p className={error === "Сохранено." ? "settings-status" : "error"} role="status">
          {error}
        </p>
      )}
      <button className="secondary settings-logout" onClick={() => void logout()} disabled={saving}>
        Выйти
      </button>
    </section>
  );
}
