# EV Update Summarizer

Car software notes are hard to read. This project takes the EV updates tracked by [PlugStatus](https://plugstatus.com/software/), asks Grok to explain each one in plain English, checks the answer, and publishes a searchable page.

For each update, the page shows:

- what changes for the owner
- which cars or regions get it
- whether to read about it before driving
- what the notes leave out
- the original notes, for comparison

## How it works

```
PlugStatus JSON  ->  Grok  ->  checks  ->  saved summaries  ->  static page
```

1. `src/plugstatus.mjs` reads the updates from the PlugStatus REST API.
2. `src/grok.mjs` sends each new update to the Grok Responses API and asks for JSON that matches a schema.
3. `src/summary.mjs` checks the answer. A failed answer gets one retry with the reasons, and is then skipped.
4. `data/summaries.json` keeps accepted answers. An update is sent again only if its notes, the prompt or the model changes.
5. `src/render.mjs` writes the page to `dist/`.

There are no npm dependencies. The project uses only what ships with Node 22.

### The checks

- Every number in a summary must appear in the source notes.
- Every listed change must point to a real feature in the notes, and only once.
- Self-driving updates always carry a driving warning. The code adds it, so it does not depend on the model.
- Text from PlugStatus and Grok is escaped before it reaches the page.

These checks catch invented figures and features. They cannot catch every mistake in wording, so the original notes stay one click away.

## Run it

You need Node 22 or newer.

Try it with three saved updates and no API key. The page shows the original notes:

```
npm run sample
```

```
npm run serve
```

Then open http://localhost:4173.

To use Grok, copy `.env.example` to `.env`, add your own key, and build from live data:

```
node --env-file=.env src/cli.mjs
```

| Setting | Default | Purpose |
|---|---|---|
| `XAI_API_KEY` | none | Your Grok API key. Without it, no new summaries are requested |
| `GROK_MODEL` | `grok-4.7` | Model to use |
| `MAX_NEW_SUMMARIES` | `25` | Most updates to summarize in one run |

## Publish it

The `Publish` workflow rebuilds the page every six hours and on each push to `main`.

1. In **Settings > Pages**, set the source to **GitHub Actions**.
2. In **Settings > Secrets and variables > Actions**, add a secret named `XAI_API_KEY`.
3. In **Actions > Publish**, choose **Run workflow**.

## Test it

```
npm test
```

The tests use a stand-in for Grok, so they need no key and cost nothing.

## Limits

- Summaries are written by AI and can be wrong. Follow the car maker's own notes.
- Coverage depends on what PlugStatus tracks.
- This project is independent of the car makers and of Grok.

## License

MIT. The license covers the code. Release notes belong to their owners.
