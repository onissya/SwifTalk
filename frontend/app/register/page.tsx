import Link from "next/link";
import { AuthForm } from "@/components/auth-form";

export default function RegisterPage() {
  return (
    <main className="auth-page">
      <section className="auth-content" data-mode="register">
        <div className="form-card-wrap auth-card">
          <Link className="auth-brand" href="/" aria-label="SwifTalk — на главную">
            <span className="brand-mark" aria-hidden="true">S</span>
            <span className="auth-brand-copy">
              <span className="auth-brand-name">SwifTalk</span>
              <span className="auth-brand-tagline">Secure Messenger</span>
            </span>
          </Link>
          <nav className="auth-tabs" aria-label="Вход и регистрация">
            <Link className="auth-tab" href="/login">Вход</Link>
            <Link className="auth-tab" href="/register" aria-current="page">Регистрация</Link>
          </nav>
          <header className="auth-heading">
            <h1>Создать аккаунт</h1>
            <p>Заполните данные для доступа к защищённому мессенджеру.</p>
          </header>
          <AuthForm mode="register" />
          <p className="auth-switch">
            Уже есть аккаунт? <Link href="/login">Войти</Link>
          </p>
        </div>
      </section>
    </main>
  );
}
