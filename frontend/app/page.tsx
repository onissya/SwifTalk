import Link from 'next/link';
import { UserSearch } from '@/components/user-search';

export default function Home() {
  return (
    <main className="shell">
      <header className="topbar">
        <Link className="brand" href="/">
          SwifTalk
        </Link>
        <nav aria-label="Основная навигация">
          <Link href="/chats">Мои чаты</Link>
          <Link href="/account">Аккаунт</Link>
          <Link href="/login">Войти</Link>
          <Link className="nav-cta" href="/register">
            Регистрация
          </Link>
        </nav>
      </header>
      <section className="hero">
        <p className="eyebrow">Личный мессенджер</p>
        <h1>
          Разговоры —
          <br />
          в реальном времени.
        </h1>
        <p>
          Найдите собеседника и начните диалог. Сейчас доступны аккаунт и поиск
          пользователей.
        </p>
        <div className="hero-actions">
          <Link className="button-link" href="/register">
            Создать аккаунт
          </Link>
          <Link className="text-link" href="/login">
            У меня уже есть аккаунт
          </Link>
        </div>
      </section>
      <UserSearch />
      <footer>Учебный MVP · работает локально</footer>
    </main>
  );
}
