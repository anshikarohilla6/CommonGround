# Common Ground

Common Ground is a minimalist social media and community platform built for the Social Media & Community Platform capstone domain. It deliberately emphasizes calm reading, small circles, and readable flows over a dense, algorithmic interface.

## What works

- JWT registration/login, bcrypt password hashing, protected API routes, and User/Moderator roles.
- Google sign-in with verified ID-token validation, when a Google OAuth client ID is configured.
- Editable profiles with avatar uploads, public/profile feeds, user discovery, follow/unfollow, likes, threaded comments/replies, bookmarks, and working post permalinks.
- Persistent one-to-one direct messages with unread indicators, message history, and automatic refresh.
- Photo and video posts with previews, captions, and server-validated uploads (12 MB per photo; 50 MB per video).
- Communities: create, join/leave, role-bearing membership, and member-only post creation.
- Persistent MongoDB models for all core social features; notifications and reports are produced through protected API endpoints.
- Ownership enforcement: authors may delete only their own posts; moderators may delete any post. Community posting requires membership.
- Responsive, component-based React interface with loading, empty, invalid-input, duplicate-action, and API-error states.

## Stack

- Client: React + Vite + React Router + plain CSS
- API: Node.js + Express + Mongoose
- Database: MongoDB
- Authentication: JWT + bcryptjs

## Local setup

1. Install Node.js 20+ and MongoDB locally, or use a MongoDB Atlas connection string. The included `server/.env` targets a local MongoDB instance at `mongodb://127.0.0.1:27017/common_ground`.
2. Copy `server/.env.example` to `server/.env` and provide a long random `JWT_SECRET` and `MONGODB_URI`.
3. Copy `client/.env.example` to `client/.env`. Set the same Google OAuth Web client ID in both env files to enable Google sign-in. In Google Cloud Console, allow `http://localhost:5173` as an authorized JavaScript origin. Without this optional configuration, password sign-in remains available and the Google button explains that setup is needed.
4. From the repository root, run `npm install`.
5. Run `npm run seed` to create sample users, communities, and posts.
6. Run `npm run dev`, then open `http://localhost:5173`.

Demo moderator: `maya@example.com` / `DemoPass123!`

Set `VITE_API_URL` in `client/.env` to the API URL. Never commit OAuth credentials or production JWT secrets.

## Public demo deployment

The included `render.yaml` defines a free Render web service for the API and a static site for the React client. To publish:

1. Push this project to a GitHub repository. Do not upload `.env` files; the repository ignores them.
2. Create a MongoDB Atlas free cluster, a database user with a strong unique password, and a database named `common_ground`. Copy the Atlas connection string and replace its password placeholder. The API sets `authSource=admin` for Atlas `mongodb+srv` URIs unless the URI already specifies an auth source.
3. In Render, choose **New → Blueprint**, connect the GitHub repository, and deploy the `render.yaml` blueprint. Set `MONGODB_URI` to the Atlas connection string when prompted. Keep the generated `JWT_SECRET`.
4. The current Render URLs are `https://common-ground-api-y39q.onrender.com` and `https://common-ground-web.onrender.com`. If Render assigns different URLs, update `CLIENT_URL` on the API and `VITE_API_URL` on the client to match, then redeploy the client.
5. In Atlas Network Access, allow connections from the deployed API. Render's free service uses changing outbound IPs, so for a demo you may need Atlas's `0.0.0.0/0` access rule; protect it with a strong database password and remove the rule when no longer needed. Never share the connection string.
6. Share the Render static-site URL with your friend. Both people create accounts there and can message each other. Free API instances may sleep when idle and take a short time to wake up.

The deployment uses a temporary filesystem for uploaded photos/videos; MongoDB-backed accounts and messages persist, but uploaded files should move to object storage before production use.

## Architecture

The browser is a presentation and state layer only. It never makes authorization decisions: it sends the JWT to the Express API, which loads the current user and authorizes each resource mutation. Mongoose models provide persistence and relationships. This boundary is intentionally kept simple so it can grow from a modular monolith into separate feed, notification, and media services when traffic requires it.

```text
React client
  -> REST API (auth middleware -> role/ownership checks -> controllers)
     -> MongoDB (User, Post, Comment, Community, Conversation, Message, Notification, Report)
```

## Key REST endpoints

| Method | Path | Purpose |
| --- | --- | --- |
| POST | `/api/auth/register`, `/api/auth/login` | Start a JWT-backed session |
| POST | `/api/auth/google` | Verify a Google ID token and start a session |
| GET/POST | `/api/conversations` | List or start direct conversations |
| GET/POST | `/api/conversations/:id/messages` | Read or send direct messages |
| GET/POST | `/api/posts` | Home feed and post creation |
| POST | `/api/posts/:id/like`, `/bookmark` | Toggle interactions |
| GET/POST | `/api/posts/:id/comments` | Read or add comments/replies |
| GET | `/api/posts/:id` | Load a post permalink |
| POST | `/api/uploads` | Upload an image or video |
| DELETE | `/api/posts/:id` | Author/moderator-only deletion |
| GET/POST | `/api/users/:username`, `/api/users/:id/follow` | Profile and follow relationship |
| GET/POST | `/api/communities`, `/api/communities/:id/join` | Community discovery, creation, joining |
| GET | `/api/notifications` | Recipient-scoped activity stream |
| POST | `/api/reports` | Report a user or post |
| GET | `/api/moderation/reports` | Moderator-only report queue |

## System design notes

For the capstone scale, a modular monolith keeps deployment and debugging manageable. All relationship tables are modeled as explicit collections or arrays with indexes on feed/post lookup paths. At higher scale, fan-out-on-write for follows, a Redis cache for hot feeds, object storage for media, and queue-based notification delivery would be appropriate. Pagination is currently bounded to 30 feed items; cursor pagination should replace that limit before production launch.

## Security checklist

- `.env` is ignored and only an `.env.example` is committed.
- Passwords are hashed with bcrypt; no plain passwords are stored.
- JWT verification is required before all private routes.
- The backend, rather than hiding UI controls, enforces moderator and ownership permissions.
- JSON body size is limited; production should add rate limiting, a real media upload allow-list, CSP/Helmet, and refresh-token rotation.

## Handbook coverage

The required social modules are represented in the data model and API: profiles, image/video posts, feed/discovery, like/comment/reply/bookmark/share, follows, direct messages, communities, notifications, reporting, and moderation. The interface implements the core user journey: register or sign in with Google -> complete/read profile -> follow/join -> create a photo/video or text post -> interact and message -> see persisted data after refresh. Email-based password reset is not configured in this local demo.
