"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { getCurrentUser } from "@/lib/api";

export default function Home() {
  const router = useRouter();

  useEffect(() => {
    let active = true;
    void getCurrentUser()
      .then(() => {
        if (active) router.replace("/chats");
      })
      .catch(() => {
        if (active) router.replace("/login");
      });

    return () => {
      active = false;
    };
  }, [router]);

  return (
    <main className="auth-page">
      <p role="status">Проверяем вход…</p>
    </main>
  );
}
