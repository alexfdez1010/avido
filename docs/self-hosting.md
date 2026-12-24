# Your own Ávido server

A server keeps your books and reading progress the same on all your devices. The Android app works without one. The web app (PWA) needs it.

It runs on your own Cloudflare account. You do not need to know how to program.

## What it costs

For one reader it normally costs nothing. Cloudflare includes this for free:

- 10 GB of storage, enough for thousands of EPUB books
- 1 million saves and 10 million reads a month
- 100,000 requests a day to the server

Cloudflare asks for a payment method to turn on storage, even if you stay within the free part. Beyond 10 GB, each extra GB costs about 2 cents of a US dollar a month. These figures are from December 2026, so check the [current prices](https://developers.cloudflare.com/r2/pricing/).

Each book can take up to 95 MB.

## Before you start

1. Create a free account at [dash.cloudflare.com](https://dash.cloudflare.com/sign-up).
2. Open [R2 in the dashboard](https://dash.cloudflare.com/?to=/:account/r2/overview) and follow the steps to turn it on. R2 is where your books are stored.

Now choose one way to create the server. The first needs a terminal, and the second only a browser.

## With one command

Install [Node.js](https://nodejs.org) 22.19 or newer. Download this project with [this link](https://github.com/alexfdez1010/avido/archive/refs/heads/main.zip) and unzip it, or clone it with Git. Then open a terminal in its `server` folder and run:

```sh
npm run setup
```

Your browser opens so you can sign in to Cloudflare. If this is your first Cloudflare project, the command also asks you to choose a name for your `workers.dev` address.

At the end you see the address of your server and your token. The token is the only key to your library, so save it in your password manager. It is shown once, and Cloudflare only receives a hash, which cannot be turned back into the token.

To save the token in a file instead of showing it, use `npm run setup -- --token-file my.token`.

## With a button

You need a GitHub or GitLab account, because Cloudflare saves a copy of the server there.

### Create a token without a terminal

1. Open [token.html](https://github.com/alexfdez1010/avido/blob/main/server/token.html) and press the download button above the code.
2. Open the downloaded file in your browser and press **Create token**. This happens on your computer and nothing is sent.
3. Save the token in your password manager. Keep the page open, because you need the hash in a moment.

### Create the server

1. Press this button:

   [![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/alexfdez1010/avido/tree/main/server)

2. Paste the **hash** in `TOKEN_HASH`. Do not paste the token there.
3. Leave the other values as they are and deploy.
4. When it finishes, copy the address of your server. It ends in `workers.dev`.

If the app says that the server is not configured, the hash is missing or incomplete. In the Cloudflare dashboard, open **Workers & Pages**, choose your server and go to **Settings** > **Variables and Secrets**. Add `TOKEN_HASH` with type **Secret**, paste the hash and press **Deploy**.

## Connect your devices

In the Android app, open **You**, tap **Connect a server** and enter the address and the token. The web app asks for them when you open it for the first time.

Use the same address and token on every device. Do not share them: whoever has the token can read, change and delete your library.

## Connect an AI assistant

Your server is also an [MCP](https://modelcontextprotocol.io) server, so Claude, ChatGPT and other assistants can work with your library. You can ask what you finished this year, how your streak is going or when you read most, and have them add books for you. They can also change your goals and delete books.

1. Open the web app, on a phone or a computer, and go to **You** > **Server** > **AI assistants**.
2. Create a password of at least 10 characters. Each assistant asks for it when it connects.
3. Copy the address, which is the one of your server followed by `/mcp`, and add it to your assistant. The same window shows the steps for each one.

You can also skip the first two steps. If there is no password yet, the page that opens when you connect the first assistant lets you create it. It asks for your token too, so that nobody else can do it before you.

The password is created once and cannot be changed from there. If you forget it, open **R2** > `avido-library` > `auth` in the Cloudflare dashboard and delete `password.json`. This disconnects every assistant, and you can then create another password.

To disconnect one assistant, press the cross next to its name in **AI assistants**.

What an assistant reads from your library goes to the company that runs it, under its own privacy policy. Connect only those you trust.

## Use your own domain

This is optional, and the domain has to be on Cloudflare already. In the dashboard, open **Workers & Pages**, choose your server and go to **Settings** > **Domains & Routes** > **Add** > **Custom Domain**. Type an address such as `books.example.com`. After a few minutes, use it in your devices.

If you use the command, you can write the domain in `server/wrangler.jsonc` instead and run `npm run setup` again. The file has an example at the end.

## Replace the token

Do this if you lose the token or somebody else has seen it. The old one stops working, and you have to connect each device again. Your books and progress stay.

- With a terminal: run `npm run token` in the `server` folder.
- With a browser: create another token as explained above. In the dashboard, open your server, go to **Settings** > **Variables and Secrets**, edit `TOKEN_HASH`, paste the new hash and press **Deploy**.

## Update the server

- With a terminal: download the project again, or run `git pull`, and then run `npm ci` and `npm run setup` in the `server` folder. Your token and data stay. If you changed `wrangler.jsonc`, keep your changes.
- With the button: replace the files in the copy that Cloudflare created in your GitHub or GitLab account with those in the `server` folder of this project. Keep your own `wrangler.jsonc` if you chose other names. Cloudflare deploys the change by itself.

## Go back to an earlier day

Before the first change of each day, the server saves a copy of your progress. It keeps the last 30, and days without changes have none. Days follow UTC time, so they may start a few hours earlier or later than yours.

You can see the available days in the dashboard, under **R2** > `avido-library` > `history`. To recover one, run this in the `server` folder with the day you want:

```sh
npm run snapshot -- --day 2026-01-31
```

This saves a file with your progress as it was before anything was saved that day. In Ávido, open **You** > **Import progress** and choose it. It replaces your current progress, so use **Export progress** first if you want to keep a copy.

These copies contain your progress, not your books.

## Make your own backups

**Export progress**, in You, saves your progress in a file. Keep the original files of your books too.

To copy everything on the server, use [rclone](https://rclone.org/install/). Cloudflare explains [how to connect it](https://developers.cloudflare.com/r2/examples/rclone/). Then run:

```sh
rclone copy r2:avido-library avido-backup
```

In that copy each book has a code instead of its name.

## Delete everything

This cannot be undone. Export your progress first if you want to keep it, and check that you still have your books.

1. Disconnect your devices in Ávido.
2. In the dashboard, open **Workers & Pages**, choose your server and go to **Settings** > **Delete**.
3. Open **R2** > `avido-library`, delete everything in the bucket and then the bucket itself, in its settings.
4. If you used the button, delete the copy in your GitHub or GitLab account.

## If something goes wrong

| What you see | What to do |
| --- | --- |
| `R2 is not turned on` | Follow step 2 of [Before you start](#before-you-start) and run the command again |
| `not_configured` | `TOKEN_HASH` is missing or incomplete. Paste the hash again |
| `unauthorized` | The token is wrong. Copy it again or [replace it](#replace-the-token) |
| `The password is not correct` ten times | Wait 15 minutes. If you forgot it, see [Connect an AI assistant](#connect-an-ai-assistant) |
| The new address does not open | Wait a few minutes. A new address takes a while to work everywhere |

To check that the server is running, open its address in a browser. You should see `avido-server`.
