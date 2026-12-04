# SwifTalk frontend

Next.js App Router frontend for the local SwifTalk demo.

## Run

The recommended setup is the repository-root Docker Compose stack. It provides
`NEXT_PUBLIC_API_URL=http://localhost:4000`; open `http://localhost:3000`.
For standalone development, copy the backend and root environment examples as
needed, set `NEXT_PUBLIC_API_URL`, then run `npm ci` and `npm run dev`.

## Phase 2 screens

- `/register` and `/login` create an account and start a cookie-authenticated session.
- `/account` updates display name, theme, notification preference, and logs out.
- The home page searches usernames for signed-in users; `/users/[username]`
  shows the public profile. The `/chats` shell follows the supplied desktop and
  mobile mockups; the profile dialog shows the signed-in user's public details.
- Direct chats load history over HTTP and exchange messages/read receipts over
  Socket.IO. The client authenticates with the HttpOnly cookie and exact API
  origin; it never reads or stores the JWT. Chat lists, conversations, and the
  profile dialog share one socket per tab; peer online and last-seen indicators
  refresh from chat summaries after presence events and reconnects.

The chat list pins the personal Favorites chat first. Direct conversations show
temporary typing status and active-chat selection. Unicode emoji remain plain
text. Account theme and notification preference persist through the existing
account API; enabled notifications show an in-app toast, with a short local
sound while the window is focused. Browser/system push notifications are not
part of this local MVP.

Chat participants can send one valid JPEG, PNG, or WebP image up to 10,000,000
bytes, 8 megapixels, and 8192 pixels per side. The backend normalizes images
before storage. Images are fetched with the authenticated cookie, displayed inside the message,
and use a fixed `Фото` chat-list preview. The profile dialog supports adding,
replacing, and removing the signed-in user's avatar. Unsupported formats and
oversized files are rejected by the backend; browser checks are only a usability
aid.

The API client sends credentials and fetches a CSRF token before state-changing
requests. The token stays in module memory; JWTs are never put in browser storage.

## Checks

```powershell
npm run lint
npm run build
```
