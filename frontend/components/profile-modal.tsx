"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import type { CurrentUser } from "@/lib/types";
import { Icon } from "@/components/icons";
import { AccountSettingsForm } from "@/components/account-settings-form";

export function ProfileModal({
  user,
  online,
  onClose,
  onUserChange,
}: {
  user: CurrentUser;
  online: boolean;
  onClose: () => void;
  onUserChange: (user: CurrentUser) => void;
}) {
  const dialog = useRef<HTMLElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    closeButton.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== "Tab") return;
      const focusable = Array.from(
        dialog.current?.querySelectorAll<HTMLElement>(
          'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])',
        ) ?? [],
      );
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
  }, [onClose]);

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        ref={dialog}
        className="profile-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="profile-heading"
      >
        <button
          ref={closeButton}
          className="modal-close"
          onClick={onClose}
          aria-label="Закрыть профиль"
        >
          <Icon name="close" />
        </button>
        <span className="avatar profile-avatar" aria-hidden="true">
          {(user.name || user.username).slice(0, 1).toUpperCase()}
        </span>
        <h2 id="profile-heading">{user.name || user.username}</h2>
        <p className="profile-email">{user.email}</p>
        <p className={`profile-presence${online ? " is-online" : ""}`} role="status">
          <span aria-hidden="true" />
          {online ? "В сети" : "Не в сети"}
        </p>
        <Link className="profile-edit-link" href="/account" onClick={onClose}>
          <Icon name="edit" size={20} />
          Редактировать профиль
        </Link>
        <div className="profile-username">
          <span aria-hidden="true">
            <Icon name="profile" size={20} />
          </span>
          <div>
            <small>Имя пользователя</small>
            <strong>@{user.username}</strong>
          </div>
        </div>
        <AccountSettingsForm
          initialUser={user}
          variant="profile"
          onUserChange={onUserChange}
        />
      </section>
    </div>
  );
}
