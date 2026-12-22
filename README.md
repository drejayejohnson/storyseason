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

Copy `.env.example` to `.env.local` and set `OPENROUTER_API_KEY` (from openrouter.ai/keys). Without a key the app runs in draft mode: it picks hooks with simple rules instead of an AI model. Set `IMAGE_MODEL` to an OpenRouter image model id as well to enable the "Generate image" button.

## Known limits

- Voice clips are matched to text with the browser's speech recogniser (Chrome and Edge only). Cut points are per phrase and approximate.
- Everything is stored in the browser (localStorage and IndexedDB). There are no accounts, and nothing syncs between devices.
- Export is WebM. Instagram and TikTok expect MP4, so convert before posting.
- No voice clone yet: bridge lines and cliffhangers are on-screen text.
