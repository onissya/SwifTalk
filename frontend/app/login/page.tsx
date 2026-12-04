import Link from "next/link";
import { AuthForm } from "@/components/auth-form";

export default function LoginPage() {
  return (
    <main className="auth-page">
      <section className="auth-content" data-mode="login">
        <div className="form-card-wrap auth-card">
          <Link className="auth-brand" href="/" aria-label="SwifTalk — на главную">
            <span className="brand-mark" aria-hidden="true">S</span>
            <span className="auth-brand-copy">
              <span className="auth-brand-name">SwifTalk</span>
              <span className="auth-brand-tagline">Secure Messenger</span>
            </span>
          </Link>
          <nav className="auth-tabs" aria-label="Вход и регистрация">
            <Link className="auth-tab" href="/login" aria-current="page">Вход</Link>
            <Link className="auth-tab" href="/register">Создать аккаунт</Link>
          </nav>
          <header className="auth-heading">
            <h1>Войти в SwifTalk</h1>
            <p>Введите ваши учётные данные для доступа к защищённому мессенджеру.</p>
          </header>
          <AuthForm mode="login" />
          <p className="auth-switch">
            Нет аккаунта? <Link href="/register">Создать аккаунт</Link>
          </p>
        </div>
      </section>
    </main>
  );
}
