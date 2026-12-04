"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  notifyChatListRefresh,
  type MessageNotification,
} from "@/lib/realtime";
import { playNotificationTone } from "@/lib/notifications";
import { useRealtime } from "@/components/realtime-provider";

export function NotificationCenter() {
  const { socket, currentUser } = useRealtime();
  const pathname = usePathname();
  const [toast, setToast] = useState<MessageNotification | null>(null);
  const seen = useRef(new Set<number>());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!socket) return;
    const onNotification = (notification: MessageNotification) => {
      if (seen.current.has(notification.messageId)) return;
      seen.current.add(notification.messageId);
      if (seen.current.size > 500) {
        const oldest = seen.current.values().next().value;
        if (oldest !== undefined) seen.current.delete(oldest);
      }
      notifyChatListRefresh();
      const isVisibleChat =
        pathname === `/chats/${notification.chatId}` &&
        document.visibilityState === "visible";
      if (!currentUser?.notificationsEnabled || isVisibleChat) return;
      setToast(notification);
      if (document.hasFocus()) playNotificationTone();
    };
    socket.on("message_notification", onNotification);
    return () => {
      socket.off("message_notification", onNotification);
    };
  }, [currentUser, pathname, socket]);

  useEffect(() => {
    if (!toast) return;
    timer.current = setTimeout(() => setToast(null), 5_000);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [toast]);

  if (!toast) return null;
  return (
    <aside className="message-toast" role="status" aria-live="polite">
      <Link href={`/chats/${toast.chatId}`} onClick={() => setToast(null)}>
        <strong>Новое сообщение</strong>
        <span>{toast.preview}</span>
      </Link>
      <button
        type="button"
        aria-label="Закрыть уведомление"
        onClick={() => setToast(null)}
      >
        ×
      </button>
    </aside>
  );
}
