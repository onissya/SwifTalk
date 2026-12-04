import Link from 'next/link';
import { AccountSettingsForm } from '@/components/account-settings-form';

export default function AccountPage() {
  return (
    <main className="shell narrow account-page-shell">
      <Link className="brand" href="/">SwifTalk</Link>
      <Link className="account-back-link" href="/chats">
        ← Назад к чатам
      </Link>
      <AccountSettingsForm />
    </main>
  );
}
