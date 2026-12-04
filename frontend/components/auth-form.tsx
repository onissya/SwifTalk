"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { apiFetch } from "@/lib/api";

export function AuthForm({ mode }: { mode: "login" | "register" }) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const registering = mode === "register";

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setError("");
    const data = Object.fromEntries(new FormData(event.currentTarget));
    if (typeof data.username === "string") {
      data.username = data.username.replace(/^@/, "");
      if (data.username.length < 3 || data.username.length > 32) {
        setError("Username должен содержать от 3 до 32 символов.");
        return;
      }
    }
    if (registering && data.password !== data.confirmPassword) {
      setError("Пароли не совпадают.");
      return;
    }
    setBusy(true);
    delete data.confirmPassword;
    try {
      await apiFetch(`/auth/${mode}`, {
        method: "POST",
        body: JSON.stringify(data),
      });
      router.push(registering ? "/login" : "/chats");
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : "";
      setError(
        message === "Unauthorized"
          ? "Неверный username или пароль."
          : message === "Email or username already exists"
            ? "Такой username или email уже зарегистрирован."
            : message || "Не удалось выполнить запрос.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="form-card" onSubmit={submit}>
      {registering && (
        <label>
          Имя для отображения
          <input
            name="name"
            maxLength={80}
            autoComplete="name"
            placeholder="Ваше имя"
          />
        </label>
      )}
      <label>
        Username
        <input
          name="username"
          required
          minLength={3}
          maxLength={33}
          autoComplete="username"
          placeholder="@username"
        />
      </label>
      {registering && (
        <label>
          Email
          <input
            name="email"
            type="email"
            required
            maxLength={254}
            autoComplete="email"
            placeholder="name@example.com"
          />
        </label>
      )}
      <label>
        Пароль
        <input
          name="password"
          type="password"
          required
          minLength={8}
          autoComplete={registering ? "new-password" : "current-password"}
        />
      </label>
      {registering && (
        <label>
          Подтверждение пароля
          <input
            name="confirmPassword"
            type="password"
            required
            minLength={8}
            autoComplete="new-password"
            placeholder="Повторите пароль"
          />
        </label>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <button disabled={busy}>
        {busy ? "Подождите…" : registering ? "Создать аккаунт" : "Войти"}
      </button>
    </form>
  );
}
