"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { apiFetch, getCurrentUser } from "@/lib/api";
import type { CurrentUser } from "@/lib/types";
import { Icon } from "@/components/icons";
import { ChatList } from "@/components/chat-list";
import { UserSearch } from "@/components/user-search";
import { ProfileModal } from "@/components/profile-modal";
import { useRealtime } from "@/components/realtime-provider";
import { Avatar } from "@/components/private-image";

export function AppShell({ children }: { children: React.ReactNode }) {
  const { connected, updateCurrentUser } = useRealtime();
  const router = useRouter();
  const pathname = usePathname();
  const [user, setUser] = useState<CurrentUser | null>(null);
  const [profileOpen, setProfileOpen] = useState(false);
  const [avatarRevision, setAvatarRevision] = useState(0);
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuError, setMenuError] = useState("");
  const menuTriggerRef = useRef<HTMLButtonElement>(null);
  const menuDialogRef = useRef<HTMLElement>(null);
  const profileTriggerRef = useRef<HTMLButtonElement>(null);
  const closeProfile = useCallback(() => {
    setProfileOpen(false);
    window.requestAnimationFrame(() => profileTriggerRef.current?.focus());
  }, []);
  const handleUserChange = useCallback(
    (updated: CurrentUser) => {
      setUser(updated);
      setAvatarRevision((revision) => revision + 1);
      updateCurrentUser(updated);
    },
    [updateCurrentUser],
  );

  const closeMenu = useCallback(() => {
    setMenuOpen(false);
    window.requestAnimationFrame(() => menuTriggerRef.current?.focus());
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    const dialog = menuDialogRef.current;
    const getFocusable = () =>
      Array.from(
        dialog?.querySelectorAll<HTMLElement>(
          'a[href], button:not(:disabled), [tabindex]:not([tabindex="-1"])',
        ) ?? [],
      );
    getFocusable()[0]?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeMenu();
        return;
      }
      if (event.key !== "Tab") return;
      const focusable = getFocusable();
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [closeMenu, menuOpen]);

  useEffect(() => {
    getCurrentUser()
      .then((current) => {
        setUser(current);
        updateCurrentUser(current);
      })
      .catch(() => setUser(null));
  }, [updateCurrentUser]);

  async function logout() {
    try {
      await apiFetch("/auth/logout", { method: "POST" });
      router.push("/login");
    } catch (reason) {
      setMenuError(
        reason instanceof Error ? reason.message : "Не удалось выйти.",
      );
    }
  }

  return (
    <div
      className={`messenger-layout${user ? " has-user" : ""}${pathname !== "/chats" ? " chat-open" : ""}${menuOpen || profileOpen ? " overlay-open" : ""}`}
    >
      <aside className="nav-rail" aria-label="Навигация">
        <button
          ref={menuTriggerRef}
          className="rail-menu"
          onClick={() => setMenuOpen(true)}
          aria-label="Открыть меню"
          aria-haspopup="dialog"
          aria-expanded={menuOpen}
        >
          <Icon name="menu" />
        </button>
        <Link className="rail-brand" href="/chats" aria-label="SwifTalk">
          <span className="brand-mark" aria-hidden="true">
            S
          </span>
          <span className="rail-brand-label" aria-hidden="true">
            SwifTalk
          </span>
        </Link>
        <button
          ref={profileTriggerRef}
          className="rail-profile"
          onClick={() => user && setProfileOpen(true)}
          disabled={!user}
          aria-label="Мой профиль"
          aria-haspopup="dialog"
        >
          <Avatar
            src={user?.avatarUrl ?? null}
            fallback={user ? (user.name || user.username).slice(0, 1).toUpperCase() : "…"}
            label={user ? user.name || user.username : "Профиль"}
            refreshKey={avatarRevision}
          />
        </button>
      </aside>

      <aside className="chat-sidebar" aria-label="Чаты и поиск">
        <UserSearch compact />
        <ChatList />
      </aside>

      <main className="conversation-pane">
        {pathname === "/chats" ? (
          <div className="conversation-empty">
            <span className="brand-mark">S</span>
            <h1>SwifTalk</h1>
            <p>Выберите чат или найдите собеседника</p>
          </div>
        ) : (
          children
        )}
      </main>

      {pathname === "/chats" && !menuOpen && !profileOpen && (
        <nav className="mobile-bottom-nav" aria-label="Основная навигация">
          <Link href="/chats" aria-current="page">
            <Icon name="chat" size={20} />
            <span>Чаты</span>
          </Link>
          <Link href="/account">
            <Icon name="settings" size={20} />
            <span>Настройки</span>
          </Link>
        </nav>
      )}

      {menuOpen && (
        <div
          className="menu-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeMenu();
          }}
        >
          <section
            ref={menuDialogRef}
            className="side-menu"
            role="dialog"
            aria-modal="true"
            aria-label="Меню пользователя"
          >
            <nav aria-label="Действия аккаунта">
              {user ? (
                <button
                  className="menu-profile"
                  onClick={() => {
                    setMenuOpen(false);
                    setProfileOpen(true);
                  }}
                >
                  <Avatar
                    src={user.avatarUrl}
                    fallback={(user.name || user.username).slice(0, 1).toUpperCase()}
                    label={user.name || user.username}
                    refreshKey={avatarRevision}
                  />
                  <span>
                    <strong>{user.name || user.username}</strong>
                    <small>Мой профиль</small>
                  </span>
                </button>
              ) : (
                <Link
                  className="menu-profile"
                  href="/login"
                  onClick={() => setMenuOpen(false)}
                >
                  Войти в аккаунт
                </Link>
              )}
              <Link href="/account" onClick={() => setMenuOpen(false)}>
                <Icon name="settings" size={20} />
                Настройки
              </Link>
              {menuError && (
                <p className="error" role="alert">
                  {menuError}
                </p>
              )}
              {user && (
                <button className="menu-logout" onClick={() => void logout()}>
                  <Icon name="logout" size={20} />
                  Выйти
                </button>
              )}
            </nav>
          </section>
        </div>
      )}

      {profileOpen && user && (
        <ProfileModal
          user={user}
          online={connected}
          onClose={closeProfile}
          onUserChange={handleUserChange}
        />
      )}
    </div>
  );
}
