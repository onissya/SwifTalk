import type {
  ChatMessage,
  ChatReadState,
  ChatSummary,
  CurrentUser,
} from "@/lib/types";

type ApiError = { message?: string | string[] };
let csrfToken: string | undefined;
const baseUrl = process.env.NEXT_PUBLIC_API_URL;

async function getCsrfToken(): Promise<string> {
  if (!csrfToken) {
    const response = await fetch(`${baseUrl}/auth/csrf`, {
      credentials: "include",
    });
    if (!response.ok)
      throw new Error("Не удалось подготовить защищённый запрос.");
    csrfToken = ((await response.json()) as { csrfToken: string }).csrfToken;
  }
  return csrfToken;
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const method = (options.method ?? "GET").toUpperCase();
  const headers = new Headers(options.headers);
  if (options.body && !headers.has("Content-Type"))
    headers.set("Content-Type", "application/json");
  if (!["GET", "HEAD", "OPTIONS"].includes(method))
    headers.set("X-CSRF-Token", await getCsrfToken());
  const response = await fetch(`${baseUrl}${path}`, {
    ...options,
    method,
    headers,
    credentials: "include",
  });
  if (method === "POST" && (path === "/auth/login" || path === "/auth/logout"))
    csrfToken = undefined;
  if (response.status === 204) return undefined as T;
  const body = (await response.json().catch(() => ({}))) as ApiError & T;
  if (!response.ok) {
    const message = body.message;
    throw new Error(
      Array.isArray(message)
        ? message.join(" ")
        : message || "Запрос не выполнен.",
    );
  }
  return body;
}

export function getCurrentUser(): Promise<CurrentUser> {
  return apiFetch<CurrentUser>("/auth/me");
}

export function getUserChats(): Promise<ChatSummary[]> {
  return apiFetch<ChatSummary[]>("/chat/user");
}

export function createDirectChat(
  userId: number,
  chatName: string,
): Promise<{ id: number }> {
  return apiFetch<{ id: number }>("/chat", {
    method: "POST",
    body: JSON.stringify({ userId, chatName }),
  });
}

export function createFavoriteChat(): Promise<{ id: number }> {
  return apiFetch<{ id: number }>("/chat/favorites", { method: "POST" });
}

export function getChatMessages(
  chatId: number,
  limit = 20,
  cursor?: number,
): Promise<ChatMessage[]> {
  const query = new URLSearchParams({ limit: String(limit) });
  if (cursor !== undefined) query.set("cursor", String(cursor));
  return apiFetch<ChatMessage[]>(
    `/messages/chat/${encodeURIComponent(String(chatId))}?${query.toString()}`,
  );
}

export function sendChatMessage(
  chatId: number,
  content: string,
): Promise<ChatMessage> {
  return apiFetch<ChatMessage>("/messages", {
    method: "POST",
    body: JSON.stringify({ chatId, content }),
  });
}

export function markChatRead(
  chatId: number,
  lastMessageId: number,
): Promise<ChatReadState> {
  return apiFetch<ChatReadState>(
    `/chat/${encodeURIComponent(String(chatId))}/read`,
    { method: "POST", body: JSON.stringify({ lastMessageId }) },
  );
}
