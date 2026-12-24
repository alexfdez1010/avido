# Ávido server

Your own server for [Ávido](https://github.com/alexfdez1010/avido): it keeps your books and reading progress in sync between your devices. It runs on your Cloudflare account and serves one reader.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/alexfdez1010/avido/tree/main/server)

Follow the [self-hosting guide](https://github.com/alexfdez1010/avido/blob/main/docs/self-hosting.md) first. It explains what you need and how to create your token.

It is also an MCP server, so that AI assistants can read your statistics and add books. See [Connect an AI assistant](https://github.com/alexfdez1010/avido/blob/main/docs/self-hosting.md#connect-an-ai-assistant).

## Commands

| Command | What it does |
| --- | --- |
| `npm run setup` | Creates the server, or updates it and keeps its token |
| `npm run token` | Replaces the token |
| `npm run snapshot -- --day 2026-01-31` | Saves the progress of that day as a file the app can import |
| `npm run game` | Copies the rules of the app for the statistics of the MCP server. Run it after changing `src/game` |
| `npm run dev` | Runs the server on this computer. Copy `.dev.vars.example` to `.dev.vars` first |
| `npm test` | Tests the built server in the real Workers runtime |
| `npm run typecheck` | Checks the types |

The first three accept `--config` and `--env`, like Wrangler. The API is described in the [server protocol](https://github.com/alexfdez1010/avido/blob/main/docs/server-protocol.md).
