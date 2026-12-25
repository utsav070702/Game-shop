# Game price check

Compares the prices of thousands of games across Steam, Epic Games, PlayStation, Xbox and Nintendo.

## Run it

Double-click `start.bat`, or run `npm start`, then open http://localhost:3000.
Needs Node.js 22.15 or newer. There is nothing to install. Run the tests with `npm test`.

The first start takes a few minutes to build the catalogue. Games appear as they are found.

`--use-system-ca` in the start command makes Node trust the certificates Windows trusts.
It is needed on PCs where a security tool such as Cloudflare WARP inspects HTTPS traffic.

### Start with Windows

`autostart-on.bat` puts a shortcut in your Startup folder, so the server starts minimised when you sign in.
`autostart-off.bat` removes it.

### On your phone

`start-phone.bat` also opens the site to your home network and prints the address to type on your phone.
Anyone on that network can then open the site, so use it only on a network you trust. Some phones only
offer "Add to Home screen" as a shortcut, because full installation needs HTTPS. On the PC,
Chrome and Edge can install it as an app from the address bar.

To use one wishlist on several devices, open the wishlist and copy its link. The link works like a
password: anyone who has it can see and change that wishlist.

### Alerts on Telegram

Open "Alerts" in the site and follow the three steps. The bot token is kept in `data/telegram.json`.
Don't share that file. Delete it to disconnect the bot.

## The chatbot

"Ask" in the corner opens a chat. It understands questions such as:

- "I played GTA, suggest a game like it under 1000", then "more" or "only on PS5";
- "horror games on sale under 500", which also sets the filters of the list, and "clear filters";
- "where is Elden Ring cheapest", "should I buy it now", "compare GTA 5 and Red Dead";
- "alert me when Hades is under 300", "show my wishlist";
- "games that run smoothly on my PC", "can my PC run Elden Ring", "games for a GTX 1650 with 8 GB RAM";
- how the site works.

The price slider in the chat counts for every list and suggestion. A price in a message wins over the slider.

It uses rules, not an AI service. It needs no key, costs nothing, sends nobody's questions to another company, and only
gives prices the site has. The other side is that it doesn't understand every sentence, and only knows about games and this site.
Which games play alike is listed in `STYLES` in `lib/styles.mjs`: add a title there to improve its suggestions.

## Trailers

A game's page plays the official trailer from Steam, Xbox, PlayStation or Nintendo. Small games often have none there. With a free key,
the site then finds a trailer on YouTube and plays it on the page. Without a key, it links to a YouTube search.

1. Open https://console.cloud.google.com/apis/library/youtube.googleapis.com and choose "Enable".
2. Under "Credentials", choose "Create credentials", "API key". Limit the key to "YouTube Data API v3".
3. Set it as `YOUTUBE_API_KEY` in `.env` on a PC, or in Vercel under Settings, Environment Variables, then redeploy.

YouTube allows about 100 searches a day for free. Each answer is kept for a month, so only the first visitor of a game's page uses one.

## Will it run on my PC?

The page reads the graphics card and the amount of memory from the browser. "My PC" in the filters shows them, and lets visitors
correct them. Browsers don't tell which processor there is, so it is guessed until someone fills it in. The specs stay in the browser:
only scores go along with a request, and the server doesn't keep them.

- The filter "Runs on my PC" keeps the games that run smoothly, or also the ones that need low settings.
- A game's page compares the PC with the minimum and recommended specs.
- "Smoothly" means that the PC meets the recommended specs. It is an estimate: the scores in `public/pc.js` are rough, and publishers
  don't all mean the same by "recommended". Add new graphics cards and processors to the lists there.

The requirements come from Steam, one game at a time. `lib/requirements.json` holds those of the games known in December 2026, and
newer games are looked up as they appear. Games that Steam doesn't sell have none, so the filter leaves them out.

## Signing in and emails

People can sign in with their Gmail account. Their wishlist is then the same on every device, and they get an email when:

- new games are added to the site (collected into at most one email an hour);
- a paid game becomes free, including Epic's weekly free games;
- the lowest price of a game on their own wishlist goes up or down, with the old price, the new price and links.

Each person can turn each of these off on the account page. Signing in uses the client ID in `lib/accounts.mjs`. Emails stay off until you set them up. To set up both yourself:

1. **Google:** open https://console.cloud.google.com/auth/clients, create a project if asked, and create an OAuth client of type
   "Web application". Under "Authorised redirect URIs" add `/index.html` at every address the site is opened at:
   `http://localhost:3000/index.html` for a PC, and `https://your-site.vercel.app/index.html` or similar online.
   Copy the client ID (no secret is needed).
   Under "Audience", publish the app, or only the test users you list can sign in.
2. **Brevo:** create a free account at https://www.brevo.com, verify a sender address, and create an API key.
   If emails stop with "unrecognised IP address", authorise the server's address under Security > Authorised IPs.
3. Fill in the settings. On a PC, copy `.env.example` to `.env`. Online, set them as environment variables where the backend
   runs: on Render if you use `BACKEND_URL`, otherwise on Vercel. Then restart or redeploy.

| Name | |
| --- | --- |
| `GOOGLE_CLIENT_ID` | the client ID from step 1. Only needed to replace the one in `lib/accounts.mjs` |
| `BREVO_API_KEY`, `MAIL_FROM` | the key and the verified sender from step 2 |
| `SITE_URL` | the address people open, for the links in emails |

- Emails are sent after a price check, so online they are only as frequent as the checks. Emails that can't be sent are tried again for a day.
- Free email plans have a daily limit. Every new-game and free-game email goes to every account, so check it as the site grows.
- Google doesn't allow signing in at a home network address such as `http://192.168.1.5:3000`.
- Accounts are kept in `data/prices.db` on a PC and in Redis online. On Render without Redis they are lost at every restart.

## Put it on Vercel

1. In Vercel, choose Add New > Project and import this repository. Leave the build settings as they are.
2. Open the project's Storage tab, add **Upstash for Redis** (it has a free plan) and connect it to the project.
   This sets `KV_REST_API_URL` and `KV_REST_API_TOKEN`.
3. Redeploy, then open the site. The first visit builds the catalogue, which takes a few minutes. Keep the page open.

Vercel doesn't keep a program running, so some things differ from the PC version:

- All games are checked every 30 minutes, but only while someone has the site open, and once a day besides.
  To check all day, let a free service such as cron-job.org open `https://your-site/api/refresh` every 30 minutes.
  `CHECK_MINUTES` (5 or more) changes the 30. Lower numbers use more of the free Vercel and Upstash allowances.
- Wishlists and alerts are kept in Redis. Alerts show on the site; Telegram alerts only work on the PC version.
- The hosted site starts its own price history. `data/` on the PC is never uploaded.

## Backend on Render, page on Vercel

Instead of running everything on Vercel, Render can run the backend (`server.mjs`):

1. Render: a Web Service from this repository. Root Directory empty, Build Command `npm install`, Start Command `npm start`.
   No environment variables are needed, except for signing in and emails (see above).
2. Vercel: set `BACKEND_URL` to the Render address, such as `https://your-service.onrender.com`, and redeploy.

Render's free servers sleep after 15 minutes without visitors, and their disk is emptied each time. The catalogue is then
built again, and accounts, wishlists, alerts and price history are lost. To keep them, connect an Upstash Redis database by setting
`KV_REST_API_URL` and `KV_REST_API_TOKEN` on Render. Prices are then checked every 30 minutes (`CHECK_MINUTES`).

## The price checks

This section describes the PC version.


- The 1,000 most popular games and every watched game are checked every 5 minutes. The others take turns,
  so each is checked every 30 minutes. PlayStation prices come in pages of 100, so there the front pages
  are read every time and the rest take turns.

- It runs inside the server (`lib/monitor.mjs`), so it works with no browser open. It stops when the
  server or the PC is off. To check prices all day, keep the server running on a PC that stays on.
- Each store is checked separately. If one fails or limits requests, only that store waits
  (5, 10, 20, 40, then 60 minutes, or as long as the store asks). Its last prices stay visible, and
  after 16 minutes (46 for games checked every 30) they are marked "last known" instead of live.
- Twice a day the stores are searched for new games, so the catalogue keeps growing.
- Every price change is saved in `data/prices.db`. History starts when the site first saw a game,
  because stores don't publish older prices. Deleting that file deletes the history and alerts.
- The database is copied to `data/backups` once a day, and the last 7 copies are kept. To go back to one,
  stop the server, delete `prices.db-wal` and `prices.db-shm`, and copy it over `data/prices.db`.
- Alerts belong to one browser, or to an account after signing in. They are collected while the page is closed and shown in "Alerts".

These settings (environment variables) control how many games are followed. Lower numbers use less data:

| Name | Default | |
| --- | --- | --- |
| `HOT_GAMES` | 1000 | popular games checked every 5 minutes |
| `STEAM_GAMES` | 4000 | most popular games on Steam |
| `XBOX_GAMES` | 800 | games from the top of the Xbox list |
| `NINTENDO_GAMES` | 1200 | most popular games on Nintendo |
| `PS5_PAGES`, `PS4_PAGES` | 10, 3 | pages of 100 products on PlayStation |
| `STEAM_DEEP`, `XBOX_DEEP` | 14000, 2400 | how far down these lists to look for prices of games that are already listed |
| `PS_DEEP_PAGES` | 150 | the same for PlayStation, in pages, for PS5 and for PS4 |

Popular games that still have no PlayStation or Xbox price are looked up by name, a few hundred at a time, and again after a week.

## Where things are

| Path | What it does |
| --- | --- |
| `server.mjs` | The server on a PC: the page, live updates and backups |
| `api/index.mjs`, `vercel.json` | The way in on Vercel |
| `lib/site.mjs` | The API, used by both |
| `lib/hosted.mjs`, `lib/redis.mjs` | Running on Vercel: storage, wishlists and price checks |
| `lib/proxy.mjs` | Connects the page on Vercel to a backend on Render |
| `lib/monitor.mjs` | The scheduler, price changes, alerts and the catalogue |
| `lib/sources.mjs` | Lists games and checks prices in bulk, store by store |
| `lib/extras.mjs` | Other editions, PS Plus and Game Pass |
| `lib/trailers.mjs`, `public/trailer.js` | The trailer on a game's page: finding the stores' own one, and playing it |
| `lib/youtube.mjs` | Finds a trailer on YouTube when no store has one |
| `lib/requirements.mjs`, `lib/requirements.json` | The PC requirements of the games |
| `public/pc.js`, `public/mypc.js` | Scores PC parts and judges if a game runs, and the "My PC" window |
| `lib/accounts.mjs` | Signing in with Google, and who is signed in |
| `lib/mail.mjs` | Writes the emails and sends them through Brevo |
| `lib/chat.mjs`, `public/chat.js` | The chatbot: its answers, and its window |
| `lib/styles.mjs` | Which games play alike, and what people call them |
| `lib/telegram.mjs` | Alerts on Telegram |
| `lib/stores.mjs` | Looks up one game in each store |
| `lib/db.mjs` | The database |
| `lib/catalog.mjs` | Games that are always included |
| `lib/match.mjs` | Decides whether two titles are the same game |
| `public/pricing.js` | Lowest price, "good time to buy", filters, collections and sorting |
| `public/history.js` | The price history chart |
| `public/themes.js` | Which 3D world and colours each game gets |
| `public/world.js`, `public/stage.js` | The 3D worlds, and the change from one to the next |
| `public/vendor/three/` | three.js 0.180.0 (MIT licence), stored here so nothing needs installing |
| `public/vendor/hls/` | hls.js 1.7.5 (Apache 2.0 licence), plays Steam's and Xbox's trailers. Only fetched when one is played |

## Themes

To change a game's look, edit `THEMES` or `KINDS` in `public/themes.js`. Other games get a world that
fits their description and colours from their own artwork. The "3D motion" button turns all movement
off, for slower PCs.

## Good to know

- The main comparison is for standard editions. A game's page also lists other editions, looked up when you open it.
- "Good time to buy" only knows prices this site recorded, and needs 14 days of them before it says so.
- PS Plus inclusion is looked up when you open a game, so it can't be used as a filter.
- Nintendo has no eShop for India. The site shows the live UK price in pounds. The rupee amount
  beside it is an estimate, so it never counts as the cheapest next to a real rupee price.
- Steam prices come from Steam's own Web API. The other stores have no public price API, so the site
  reads the same public data their web pages use. A store redesign can break its prices until
  `lib/sources.mjs` is updated.
- Before putting this site on the internet, check each store's terms or switch to a licensed
  price feed. The server only accepts connections from this PC by default. `HOST`, `PORT` and `SITE_HOST`
  (the site's domain name) are the settings a host needs. People sign in with Google, so there are no passwords.
