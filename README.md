# Check the Tape

[![Made with pollinations.ai](https://raw.githubusercontent.com/pollinations/pollinations/main/packages/ui/src/brand/badge-made-with.svg)](https://pollinations.ai/?ref=badge)

**Pause the clip. Check the claim.**

Check the Tape turns a video, podcast, or transcript into a short evidence board. Paste a transcript or upload a recording; it finds up to five checkable claims, runs a live web search for each, and gives every claim a verdict with links to the sources it relied on.

**Live app:** https://mhmdrizki803-boop.github.io/check-the-tape/

Built for Pollinations quest **#23942**.

## How it works

1. **Read the tape** — paste a transcript (timestamps optional) or upload an audio/video file. Uploads are transcribed with `openai/whisper-large-v3` via Pollinations.
2. **Find claims** — the free text model `openai/gpt-5.4-nano` extracts up to five distinct, self-contained factual claims.
3. **Search the record** — each claim gets a live `web_search_exa` call through Pollinations' Exa MCP endpoint (up to four results per claim).
4. **Rule on the evidence** — the text model chooses `supported`, `contradicted`, `mixed`, or `unverifiable` using only the retrieved evidence, and cites source numbers. The app maps those numbers back to real Exa URLs.

## Billing & sign-in

- Click **Connect Pollinations** in the header. The app uses the standard `<polli-connect>` widget and never asks for a pasted API key.
- All requests use the connected user's own Pollinations balance. No app key is needed and there is no server.
- Default runs use free text/transcription models plus Exa search at **$0.007 per claim** (one search per claim, up to five claims). Quest credit can be used for the free models and searches.
- The widget is configured with a **$2 budget cap** and **1-day expiry** for the session.

Pollinations is the only backend. Audio files are sent directly from the browser to `gen.pollinations.ai/v1/audio/transcriptions`; transcripts are not stored by this app.

## Inputs

- **Transcript:** up to 18,000 characters. Timestamps like `[00:42]` are preserved in the claim cards when the model can match one.
- **Audio / video:** mp3, m4a, wav, mp4, webm, mpeg/mpga up to **25 MB**. The first 18,000 characters of the timestamped transcript are checked.
- No YouTube URL fetching: browsers cannot read YouTube audio/transcripts directly across origins, so paste a transcript or upload a file instead.

## What the verdicts mean

| Verdict | Meaning |
| --- | --- |
| **Supported** | The retrieved sources clearly agree with the claim. |
| **Contradicted** | The retrieved sources clearly show the claim is false. |
| **Mixed** | Sources conflict, or the claim is only partly true. |
| **Unverifiable** | There is not enough usable evidence to decide. |

Verdicts are AI-assisted and limited to the search results returned. Open the cited sources before relying on a verdict.

## Run locally

No build step, no dependencies, no server. From this directory:

```bash
python3 -m http.server 8787
# open http://localhost:8787
```

The page loads the `<polli-connect>` widget from jsDelivr and calls the Pollinations API directly from the browser. GitHub Pages serves the same files.

## Files

- `index.html` — page structure and `<polli-connect>` widget
- `styles.css` — editorial card layout, responsive states, verdict stamps
- `app.js` — auth, transcription, claim extraction, Exa SSE parsing, verdict rendering, report copy
- `screenshot.png` — app screenshot used for the catalog submission

## Privacy

- No analytics, no cookies set by the app, no transcript storage.
- Your Pollinations session key stays in the widget/page memory for the session.
- Transcript text, audio uploads, and extracted claims are sent to Pollinations to perform the requested checks.

## License

MIT — see [LICENSE](LICENSE).
