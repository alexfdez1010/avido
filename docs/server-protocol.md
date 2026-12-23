# Server protocol

Contract between the Ávido clients (Android app and PWA) and a self-hosted Ávido
server. One server belongs to one reader. Version: `1`.

## Authentication

Every `/v1/*` request sends `Authorization: Bearer <token>`. The server only knows
`TOKEN_HASH`, the lowercase hex SHA-256 of the token, and compares digests in constant
time. The token is 32 random bytes encoded as base64url with the prefix `avido_`, so a
fast hash is enough. A missing or malformed `TOKEN_HASH` answers `503 not_configured`.

CORS allows any origin, because no cookies are used. Exposed headers: `ETag`,
`Content-Length`, `Content-Range`, `Accept-Ranges`.

Errors are JSON: `{ "error": "<code>" }` with codes `unauthorized` (401),
`not_configured` (503), `not_found` (404), `method_not_allowed` (405), `invalid` (400),
`conflict` (412), `too_large` (413), `upstream` (502).

## Endpoints

| Request | Answer |
| --- | --- |
| `GET /` | No auth. `{ "name": "avido-server", "protocol": 1 }` |
| `GET /v1/status` | `{ "protocol": 1, "books": <n>, "bytes": <n> }` |
| `GET /v1/state` | Sync document and its `ETag`. `404 not_found` when there is none |
| `PUT /v1/state` | Stores the document. Requires `If-Match: <etag>` or `If-None-Match: *` when creating (`400` with neither). `412 conflict` when it changed. Answers `204` with the new `ETag`. Limit 10 MB |
| `GET /v1/events` | WebSocket. Tells the other devices at once that something changed. See Live updates |
| `GET /v1/state/history` | `{ "snapshots": { "day": "YYYY-MM-DD", "size": <n> }[] }`, newest first |
| `GET /v1/state/history/:day` | The document as it was at the start of that UTC day's writes |
| `GET /v1/books` | `{ "books": ServerBook[] }`, every book, no paging |
| `GET`/`HEAD /v1/books/:id` | File bytes. Supports `Range`, `ETag` and `If-None-Match` |
| `PUT /v1/books/:id` | Raw bytes. Headers `X-File-Name` (percent-encoded UTF-8) and `Content-Length`. Idempotent. Answers `201` with the `ServerBook`. Limit 95 MB, because Cloudflare caps free-plan request bodies at 100 MB |
| `GET /v1/books/:id/cover` | Cover of an EPUB, with its `ETag`. `204` when the book has none, and `404 not_found` when there is no such book |
| `DELETE /v1/books/:id` | `204`, also when it did not exist |
| `GET /v1/gutenberg?url=<https url>` | Proxy for the PWA, since Project Gutenberg sends no CORS headers. Only `https://www.gutenberg.org` paths `/ebooks/…` and `/cache/epub/…`; redirects are followed only inside `gutenberg.org` |

`ServerBook = { id, fileName, size, uploadedAt }`, `uploadedAt` in epoch milliseconds.

The book `:id` is the lowercase hex SHA-256 of `` `${fileName}:${size}` ``, with the name
exactly as in the header. The server rejects an id that does not match (`400 invalid`), and
accepts only `.epub`, `.pdf`, `.txt`, `.md` and `.markdown`. This is the identity already
used by the library and by progress backups, so every device computes the same id.

The server takes the cover out of the stored EPUB the first time a device asks for it, keeps
it in R2 under `covers/:id` and deletes it with the book. Devices never upload covers. They
keep a copy of each one, so the library also shows them offline and before downloading a book.

## Sync document

JSON, owned by the clients; the server only checks that it is a JSON object.

```ts
type SyncDocument = {
  format: 'avido-sync';
  version: 1;
  updatedAt: number;
  /** Portable progress, exactly as in progress backups (src/lib/progress-backup.ts). */
  progress: ProgressBackup;
  /** Book key (`fileName:size`) to deletion time. */
  deleted: Record<string, number>;
  /** Last write applied per device, to recognise a write whose answer was lost. */
  ops: Record<string, string>;
};
```

Clients merge three ways, `remote + (local - base)`, where `base` is the last document
this device synced:

- Counters (XP, seconds, pages, sessions, hours, quests done…) add the local change to the
  remote value, per day and in the totals. Reading on two devices on the same day adds up.
- Bests (`longest`, `bestStreak`, `longestSession`, `maxProgress`) take the maximum.
- Sets (`unlocked`, `finished`, day `quests`, `flags`, `bookmarks`) are unions. A bookmark in
  `base` that one side removed stays removed.
- A book position comes from the side with the latest `lastOpenedAt`.
- Profile values take the local one only if it changed since `base`.

On the first connection there is no `base`. If both sides have history, each day takes the
maximum of both instead of the sum, because a device may hold a restored copy of the same
history, and totals grow by what the days grew.

A device persists its pending operation id and document before `PUT`. If the answer is lost
and the next `GET` shows that id under `ops[deviceId]`, the write had landed and becomes the
new `base`. On `412` the client reads again and repeats the merge.

## Live updates

A Durable Object keeps the open sockets, using WebSocket hibernation so idle connections
cost nothing. Browsers cannot set headers on a WebSocket, so the token travels in
`Sec-WebSocket-Protocol: avido, <token>`; the server answers with the protocol `avido`.
It never goes in the URL. After each successful `PUT /v1/state` the server sends
`{ "type": "state", "etag": "<etag>" }`, and after a book upload or deletion
`{ "type": "books" }`. `ping` is answered with `pong` without waking the object.

Messages are only hints. R2 stays the single source of truth: a client that receives one
ignores it when it already has that `etag`, and otherwise runs its normal sync. A client
without a socket polls `GET /v1/state` with `If-None-Match` (`304` when nothing changed)
every 30 seconds in the foreground and reconnects with increasing delays. A failure to
notify never fails the write.

Local changes are sent about two seconds after the reader stops turning pages, at least
every 15 seconds of continuous reading, and immediately on leaving the book or the app.

## Protection against data loss

- Local data is written first and always; the server is never needed to read.
- Every state write is conditional, so no device can overwrite a version it has not merged.
- Before the first write of each UTC day the server copies the current document to a
  snapshot, and keeps the last 30. A failed snapshot fails the write, which the client retries.
- A client refuses to upload a document that would lower a total, drop a day, an
  achievement or a finished book known by both sides, except after an explicit restore.
- A document that fails validation or has a newer `version` is never overwritten: the client
  stops syncing, keeps its data and shows the error.
- Disconnecting, a wrong token or an empty answer never delete local data.
