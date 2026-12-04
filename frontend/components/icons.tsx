import type { ReactNode } from "react";

export type IconName =
  | "menu"
  | "search"
  | "close"
  | "send"
  | "profile"
  | "edit"
  | "settings"
  | "logout";

const paths: Record<IconName, ReactNode> = {
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  search: (
    <>
      <circle cx="10.8" cy="10.8" r="6.8" />
      <path d="m16 16 4.5 4.5" />
    </>
  ),
  close: <path d="m6 6 12 12M18 6 6 18" />,
  send: <path d="m21 3-7.3 18-3.6-7.1L3 10.3 21 3Zm0 0L10.1 13.9" />,
  profile: (
    <>
      <circle cx="12" cy="8" r="3.5" />
      <path d="M4.5 20a7.5 7.5 0 0 1 15 0" />
    </>
  ),
  edit: <path d="m4 16.5-.8 4.3 4.3-.8L19.8 7.7a2.1 2.1 0 0 0-3-3L4 16.5ZM14.8 6.7l2.5 2.5" />,
  settings: (
    <>
      <path d="M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7Z" />
      <path d="m19.4 13.5 1.2 1-.9 2.2-1.6-.1a7.9 7.9 0 0 1-1.3 1.3l.1 1.6-2.2.9-1-1.2a8 8 0 0 1-1.8 0l-1 1.2-2.2-.9.1-1.6a7.9 7.9 0 0 1-1.3-1.3l-1.6.1-.9-2.2 1.2-1a8 8 0 0 1 0-1.8l-1.2-1 .9-2.2 1.6.1a7.9 7.9 0 0 1 1.3-1.3L8.7 5.7l2.2-.9 1 1.2a8 8 0 0 1 1.8 0l1-1.2 2.2.9-.1 1.6a7.9 7.9 0 0 1 1.3 1.3l1.6-.1.9 2.2-1.2 1a8 8 0 0 1 0 1.8Z" />
    </>
  ),
  logout: <path d="M10 4H5v16h5M14 8l4 4-4 4m4-4H9" />,
};

export function Icon({
  name,
  size = 24,
}: {
  name: IconName;
  size?: number;
}) {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {paths[name]}
    </svg>
  );
}
