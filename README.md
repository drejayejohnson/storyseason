# StorySeason

Talk for 20 minutes, get a five-part story series in your own voice.

A coach answers five interview questions out loud. StorySeason transcribes each answer with a time for every word, picks the strongest lines, and cuts five short vertical videos from the coach's own recording: hook first, cliffhanger last, and a "Comment KEYWORD" invitation at the end of the final part. Nothing is rewritten or invented; every spoken line is word for word.

## What it does

- **Interview** with five questions (origin, enemy, proof, objection, invitation). After each answer it asks one or two follow-up questions that pull out what the story is missing (the moment, the feeling, the exact words, the number).
- **Clean voice cuts.** Recordings are transcribed on the server with word-level timing, so cuts land between words and it works in any current browser, including Safari on iPhone.
- **AI editor** chooses the hook and the lines for each part. "Try a different hook" recuts one part without touching the others.
- **Studio** with four caption styles, background music (three built-in beds generated in the browser, or your own track), B-roll images you upload or generate in the chosen visual style, and a button to record the on-screen text lines in your own voice.
- **MP4 export** (H.264 video, AAC audio, 720×1280) made in the browser, ready for Instagram, TikTok and YouTube Shorts.
- **Accounts.** Seasons, recordings and images are saved to the account and follow the coach to any device.
- **Story bank.** Every interview is kept. A new season can reuse any earlier answer, recording included.

## How it is built

- Next.js App Router code, run on Cloudflare Workers through [vinext](https://github.com/cloudflare/vinext).
- Workers KV (`STORE`) holds accounts, sessions, seasons and files. Workers AI (`AI`) runs Whisper for transcription.
- OpenRouter (`OPENROUTER_API_KEY`) runs the story editor, the follow-up questions and image generation.
- MP4 files are encoded in the browser with WebCodecs and [Mediabunny](https://mediabunny.dev).

## Run it locally

```bash
npm install
```

```bash
STORYSEASON_NO_AI=1 npm run build && STORYSEASON_NO_AI=1 npm run start
```

`STORYSEASON_NO_AI=1` leaves out the transcription binding, which only runs on Cloudflare. Without it you need to be logged in to Cloudflare (`npx cf auth login`). To use the AI editor locally, copy `.env.example` to `.env` and add your OpenRouter key.

## Deploy

Every push to `main` deploys through GitHub Actions (`.github/workflows/deploy.yml`). The repository needs two secrets: `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`. The Worker needs one secret, set in the Cloudflare dashboard under the Worker's Settings, Variables and Secrets: `OPENROUTER_API_KEY`.

Optional Worker variables: `STORY_MODEL` (default `anthropic/claude-sonnet-5.6`) and `IMAGE_MODEL` (default `google/gemini-3.1-flash-image`).

## Accounts and cost control

- The first person to create an account becomes the site owner.
- Nobody else can sign up until the owner sets an invite code (account menu, top right) and shares it.
- The AI editor, follow-ups, transcription and image generation only work for signed-in accounts, and each account has daily limits, so a stranger with the link cannot spend the OpenRouter credit.
- Signed-out visitors can still try the app in draft mode; their work stays in their browser.

## Known limits

- No password reset yet. A forgotten password means a new account.
- On-screen text lines are voiced by recording them; there is no synthetic voice clone.
- Workers KV on the free plan allows 1,000 writes a day, which is enough for a small pilot but not for many active users.
- MP4 export needs a browser with WebCodecs (Chrome, Edge, Safari 16.4 or later, Firefox 130 or later). Older browsers fall back to a real-time recording.
