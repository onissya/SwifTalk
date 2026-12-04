import type { PeerPresence } from "@/lib/types";

export const PRESENCE_HEARTBEAT_INTERVAL_MS = 15_000;

export function formatPresence(presence: PeerPresence): string {
  if (presence.status === "online") return "В сети";
  if (presence.status === "unknown") return "Статус недоступен";
  if (!presence.lastSeenAt) return "Не в сети";
  const lastSeen = new Intl.DateTimeFormat(undefined, {
    dateStyle: "short",
    timeStyle: "short",
  }).format(new Date(presence.lastSeenAt));
  return `Был(а) в сети ${lastSeen}`;
}
