# Front-end and back-end system design

## Front-end

Routes are feature-oriented: Feed, Communities, Discovery, Saved Posts, Profiles, and Authentication. `Auth` is a narrow context for session identity and token handling. Each feature asks a small API helper for data and renders reusable `PostCard`, `Composer`, `Avatar`, and `Follow` components. This keeps server state close to the page while avoiding a global store for a capstone-sized product.

The visual system is intentionally spare: a warm off-white canvas, one ink color, a lime accent, soft borders, readable whitespace, and a two-column desktop/one-column mobile layout. The interface gives each action a visible state rather than concealing complex functionality behind decorative UI.

## Back-end

`server.js` is organized around REST resources. The `auth` middleware verifies the JWT and hydrates the actor once. Resource routes then apply specific ownership or role checks. This is important: a caller cannot delete an arbitrary post merely because the button is hidden in the browser.

| Domain | Primary model | Relationship |
| --- | --- | --- |
| Identity | User | followers/following, role, blocked users |
| Publishing | Post, Comment | Post author and optional community; threaded comment parent |
| Community | Community | owner plus role-bearing members |
| Engagement | likes, bookmarkedBy, Follow | user-post and user-user relationships |
| Safety | Report, Notification | recipient/reporter and target references |

## Primary sequence

```text
User signs in -> API verifies JWT -> user follows people / joins community
-> user creates post -> API validates membership and stores post
-> another user likes or comments -> API persists interaction and writes notification
-> recipient reads a personalized feed or notification stream
-> report -> moderator-only queue -> moderation decision
```

## Production evolution

Keep the current Mongo collections as the source of truth. Move image uploads to signed object-storage URLs and virus/format scanning; introduce a queue for notifications and a background worker for fan-out; serve feed pages through cursor-based indexes; cache common public/community reads. These upgrades preserve the existing REST contracts.
