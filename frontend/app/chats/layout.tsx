import { AppShell } from "@/components/app-shell";
import { RealtimeProvider } from "@/components/realtime-provider";
import { NotificationCenter } from "@/components/notification-center";

export default function ChatsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <RealtimeProvider>
      <AppShell>{children}</AppShell>
      <NotificationCenter />
    </RealtimeProvider>
  );
}
