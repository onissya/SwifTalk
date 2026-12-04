import Link from 'next/link';
import { UserProfile } from '@/components/user-profile';

export default async function ProfilePage({ params }: { params: Promise<{ username: string }> }) {
  const { username } = await params;
  return <main className="shell narrow"><Link className="brand" href="/">SwifTalk</Link><UserProfile username={username} /></main>;
}
