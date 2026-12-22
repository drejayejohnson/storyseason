# StorySeason (MVP)

Talk for 20 minutes, get a five-part story series in your own voice that ends in a keyword call to action.

## What it does

1. **Offer** – name, audience, price, benefits, comment keyword, visual style.
2. **Interview** – five questions, one per episode role (the moment, the old way, the client who almost quit, the near no, the invitation). Record in the browser or type.
3. **Story bank** – the stories and best verbatim quotes found in the answers.
4. **Season** – five episodes cut only from the coach's own words: a hook first, an on-screen cliffhanger last, and "Comment KEYWORD" on the final part. Each episode has a 9:16 preview, an editable cut, three B-roll scenes (upload, generate, or animated backdrop), a post caption, and WebM export.

## Run it

```bash
npm install
npm run dev
```

## Turn on the AI editor

The app reads one secret, `OPENROUTER_API_KEY` (create it at openrouter.ai/keys). Without it the app runs in draft mode and picks hooks with simple rules.

- **On your computer:** create a file named `.env` in the project folder containing `OPENROUTER_API_KEY=your-key`. It is ignored by git.
- **On Cloudflare:** open the `storyseason` Worker in the Cloudflare dashboard, go to Settings, then Variables and Secrets, and add a secret named `OPENROUTER_API_KEY`.

Optional variables: `STORY_MODEL` (any OpenRouter model id) and `IMAGE_MODEL` (an OpenRouter image model id, which enables the "Generate image" button).

## Host on Cloudflare

The project is set up for Cloudflare Workers with vinext. Every push to `main` deploys through GitHub Actions (`.github/workflows/deploy.yml`) once the repo has two secrets: `CLOUDFLARE_API_TOKEN` (an "Edit Cloudflare Workers" token) and `CLOUDFLARE_ACCOUNT_ID`.

To deploy from your own computer instead:

```bash
npx cf auth login
npm run deploy:vinext
```

`npm run build:vinext` and `npm run start:vinext` build and preview the Worker locally.

## Known limits

- Voice clips are matched to text with the browser's speech recogniser (Chrome and Edge only). Cut points are per phrase and approximate.
- Everything is stored in the browser (localStorage and IndexedDB). There are no accounts, and nothing syncs between devices.
- Export is WebM. Instagram and TikTok expect MP4, so convert before posting.
- No voice clone yet: bridge lines and cliffhangers are on-screen text.
