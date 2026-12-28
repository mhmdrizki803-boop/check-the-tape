const CFG = {
  CHAT_URL: "https://gen.pollinations.ai/v1/chat/completions",
  TRANSCRIBE_URL: "https://gen.pollinations.ai/v1/audio/transcriptions",
  EXA_URL: "https://gen.pollinations.ai/mcp/exa",
  TEXT_MODEL: "openai/gpt-5.4-nano",
  TRANSCRIBE_MODEL: "openai/whisper-large-v3",
  MAX_CLAIMS: 5,
  MAX_TRANSCRIPT_CHARS: 18000,
  MAX_FILE_BYTES: 25 * 1024 * 1024,
  CONCURRENCY: 3,
  EXA_RESULTS: 4,
};

const SAMPLE_TRANSCRIPT = `[00:07] The Great Wall of China is the only man-made structure visible from space with the naked eye.
[00:29] Honey never spoils — archaeologists have found edible honey in ancient Egyptian tombs.
[00:52] Humans use only ten percent of their brains.
[01:14] The Eiffel Tower can grow taller in summer because heat expands the iron.`;

const VERDICT_LABELS = {
  supported: "Supported",
  contradicted: "Contradicted",
  mixed: "Mixed",
  unverifiable: "Unverifiable",
};

const VERDICT_ORDER = ["supported", "contradicted", "mixed", "unverifiable"];

const els = {
  connect: document.querySelector("polli-connect"),
  connectNote: document.getElementById("connectNote"),
  modeTranscript: document.getElementById("modeTranscript"),
  modeAudio: document.getElementById("modeAudio"),
  transcriptPane: document.getElementById("transcriptPane"),
  audioPane: document.getElementById("audioPane"),
  transcriptInput: document.getElementById("transcriptInput"),
  charCount: document.getElementById("charCount"),
  sampleBtn: document.getElementById("sampleBtn"),
  mediaInput: document.getElementById("mediaInput"),
  dropZone: document.getElementById("dropZone"),
  fileCard: document.getElementById("fileCard"),
  fileName: document.getElementById("fileName"),
  fileMeta: document.getElementById("fileMeta"),
  removeFileBtn: document.getElementById("removeFileBtn"),
  checkBtn: document.getElementById("checkBtn"),
  emptyState: document.getElementById("emptyState"),
  notice: document.getElementById("notice"),
  statusBox: document.getElementById("statusBox"),
  statusTitle: document.getElementById("statusTitle"),
  statusDetail: document.getElementById("statusDetail"),
  progressTrack: document.getElementById("progressTrack"),
  progressFill: document.getElementById("progressFill"),
  resultsHead: document.getElementById("resultsHead"),
  resultsSummary: document.getElementById("resultsSummary"),
  resultsNote: document.getElementById("resultsNote"),
  results: document.getElementById("results"),
  deskMeta: document.getElementById("deskMeta"),
  copyBtn: document.getElementById("copyBtn"),
  clearBtn: document.getElementById("clearBtn"),
};

const state = {
  apiKey: null,
  mode: "transcript",
  file: null,
  busy: false,
  runId: 0,
  cards: [],
  sourceLabel: "",
  trimmed: false,
};

/* ---------- Connection & controls ---------- */

function syncConnection() {
  state.apiKey = (els.connect && els.connect.apiKey) || null;
  const connected = Boolean(state.apiKey);
  els.connectNote.textContent = connected
    ? "Connected — checks bill to your balance."
    : "Connect to run a check.";
  els.connectNote.classList.toggle("is-connected", connected);
  syncControls();
}

function syncControls() {
  const connected = Boolean(state.apiKey);
  const hasInput =
    state.mode === "transcript"
      ? els.transcriptInput.value.trim().length > 0
      : Boolean(state.file);
  const hasDone = state.cards.some((card) => card.status === "done");

  els.checkBtn.disabled = state.busy || !connected || !hasInput;
  els.checkBtn.innerHTML = state.busy
    ? "Checking…"
    : 'Check the tape <span aria-hidden="true">→</span>';
  els.modeTranscript.disabled = state.busy;
  els.modeAudio.disabled = state.busy;
  els.sampleBtn.disabled = state.busy;
  els.transcriptInput.disabled = state.busy;
  els.mediaInput.disabled = state.busy;
  els.removeFileBtn.disabled = state.busy;
  els.dropZone.setAttribute("aria-disabled", state.busy ? "true" : "false");
  els.copyBtn.disabled = state.busy || !hasDone;
  els.clearBtn.disabled =
    state.busy || (state.cards.length === 0 && els.notice.hidden);
}

function setMode(mode) {
  if (state.busy) return;
  state.mode = mode;
  const isTranscript = mode === "transcript";
  els.transcriptPane.hidden = !isTranscript;
  els.audioPane.hidden = isTranscript;
  els.modeTranscript.classList.toggle("is-active", isTranscript);
  els.modeAudio.classList.toggle("is-active", !isTranscript);
  els.modeTranscript.setAttribute("aria-pressed", String(isTranscript));
  els.modeAudio.setAttribute("aria-pressed", String(!isTranscript));
  clearNotice();
  syncControls();
}

function updateCharCount() {
  const length = els.transcriptInput.value.length;
  els.charCount.textContent = `${length.toLocaleString("en-US")} / ${CFG.MAX_TRANSCRIPT_CHARS.toLocaleString("en-US")}`;
}

/* ---------- Notices & status ---------- */

function clearNotice() {
  els.notice.hidden = true;
  els.notice.className = "notice";
  els.notice.replaceChildren();
  syncControls();
}

function showNotice(title, detail, kind = "error") {
  els.notice.className = kind === "info" ? "notice info" : "notice";
  const heading = document.createElement("strong");
  heading.textContent = title;
  const body = document.createElement("span");
  body.textContent = detail;
  els.notice.replaceChildren(heading, body);
  els.notice.hidden = false;
  syncControls();
}

function setStatus(title, detail, percent = null) {
  els.statusBox.hidden = false;
  els.statusTitle.textContent = title;
  els.statusDetail.textContent = detail || "";
  if (percent === null || Number.isNaN(Number(percent))) {
    els.progressTrack.classList.add("indeterminate");
    els.progressTrack.removeAttribute("aria-valuenow");
    els.progressFill.style.width = "";
  } else {
    const value = Math.max(0, Math.min(100, Math.round(Number(percent))));
    els.progressTrack.classList.remove("indeterminate");
    els.progressTrack.setAttribute("aria-valuenow", String(value));
    els.progressFill.style.width = `${value}%`;
  }
}

function hideStatus() {
  els.statusBox.hidden = true;
  els.progressTrack.classList.remove("indeterminate");
  els.progressFill.style.width = "0";
}

function friendlyError(error) {
  const message = String((error && error.message) || error || "Unknown error");
  if (/insufficient|balance|credit|\b402\b/i.test(message)) {
    return "Your Pollinations balance is too low for this check. Top up or use quest credit, then retry.";
  }
  if (/\b401\b|unauthori[sz]ed|session expired|invalid api key/i.test(message)) {
    return "Your Pollinations session expired or was rejected. Reconnect and try again.";
  }
  if (/\b429\b|rate limit|too many requests/i.test(message)) {
    return "Pollinations rate-limited this request. Wait a moment, then retry.";
  }
  return message || "Something went wrong.";
}

/* ---------- File handling ---------- */

function formatBytes(bytes) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function acceptFile(file) {
  if (!file || state.busy) return;
  const name = file.name.toLowerCase();
  const ext = name.includes(".") ? name.slice(name.lastIndexOf(".")) : "";
  const allowedExt = [".mp3", ".mp4", ".mpeg", ".mpga", ".m4a", ".wav", ".webm"];
  const allowedMime =
    file.type.startsWith("audio/") ||
    file.type === "video/mp4" ||
    file.type === "video/webm";
  if (!allowedExt.includes(ext) && !allowedMime) {
    showNotice(
      "That file type isn’t supported",
      "Use mp3, m4a, wav, mp4, or webm so the transcription model can read it."
    );
    return;
  }
  if (file.size === 0) {
    showNotice("That file is empty", "Pick a recording that contains audio.");
    return;
  }
  if (file.size > CFG.MAX_FILE_BYTES) {
    showNotice(
      "That recording is too large",
      `Keep it under 25 MB (this one is ${formatBytes(file.size)}).`
    );
    return;
  }
  state.file = file;
  els.fileName.textContent = file.name;
  els.fileMeta.textContent = `${formatBytes(file.size)} · ${file.type || "audio/video"}`;
  els.fileCard.hidden = false;
  els.dropZone.hidden = true;
  clearNotice();
  syncControls();
}

function clearFile() {
  state.file = null;
  els.mediaInput.value = "";
  els.fileCard.hidden = true;
  els.dropZone.hidden = false;
  syncControls();
}

/* ---------- HTTP helpers ---------- */

function extractErrorText(raw) {
  const text = String(raw || "").trim();
  if (!text) return "";
  try {
    const data = JSON.parse(text);
    return (
      (data && data.error && data.error.message) ||
      (data && typeof data.error === "string" && data.error) ||
      (data && data.message) ||
      ""
    );
  } catch {
    return text.replace(/\s+/g, " ").slice(0, 240);
  }
}

function errorFromResponse(status, raw) {
  const detail = extractErrorText(raw);
  if (status === 401) return new Error("401 Unauthorized — session rejected.");
  if (status === 402) return new Error("402 — insufficient Pollinations balance.");
  if (status === 429) return new Error("429 — rate limited.");
  return new Error(detail || `Request failed with HTTP ${status}.`);
}

async function callText(system, user, apiKey) {
  const response = await fetch(CFG.CHAT_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: CFG.TEXT_MODEL,
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
    }),
  });
  const raw = await response.text();
  if (!response.ok) throw errorFromResponse(response.status, raw);
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new Error("The text model returned an unreadable response.");
  }
  const content = data && data.choices && data.choices[0] && data.choices[0].message
    ? data.choices[0].message.content
    : null;
  let text = "";
  if (typeof content === "string") {
    text = content;
  } else if (Array.isArray(content)) {
    text = content
      .map((part) => (typeof part === "string" ? part : (part && part.text) || ""))
      .join("");
  }
  if (!text.trim()) throw new Error("The text model returned an empty answer.");
  return text.trim();
}

function parseJsonReply(raw) {
  let text = String(raw || "").trim();
  text = text.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "");
  try {
    return JSON.parse(text);
  } catch {
    const objectStart = text.indexOf("{");
    const arrayStart = text.indexOf("[");
    const starts = [objectStart, arrayStart].filter((index) => index >= 0);
    if (starts.length) {
      const start = Math.min(...starts);
      const opener = text[start];
      const closer = opener === "{" ? "}" : "]";
      const end = text.lastIndexOf(closer);
      if (end > start) {
        try {
          return JSON.parse(text.slice(start, end + 1));
        } catch {
          /* fall through */
        }
      }
    }
  }
  throw new Error("The model did not return valid JSON.");
}

/* ---------- Transcription ---------- */

function formatTimestamp(seconds) {
  const total = Math.max(0, Math.floor(Number(seconds) || 0));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

async function transcribe(file, apiKey) {
  const form = new FormData();
  form.append("file", file, file.name);
  form.append("model", CFG.TRANSCRIBE_MODEL);
  form.append("response_format", "verbose_json");
  const response = await fetch(CFG.TRANSCRIBE_URL, {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}` },
    body: form,
  });
  const raw = await response.text();
  if (!response.ok) throw errorFromResponse(response.status, raw);
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new Error("The transcription service returned an unreadable response.");
  }
  if (Array.isArray(data.segments) && data.segments.length) {
    const lines = data.segments
      .map((segment) => {
        const text = String(segment.text || "").trim();
        if (!text) return "";
        return `[${formatTimestamp(segment.start)}] ${text}`;
      })
      .filter(Boolean);
    if (lines.length) return lines.join("\n");
  }
  if (typeof data.text === "string" && data.text.trim()) return data.text.trim();
  throw new Error("The transcription service returned no text.");
}

/* ---------- Claim extraction ---------- */

async function extractClaims(transcript, apiKey) {
  const system = `You are a careful fact-check producer. Extract up to ${CFG.MAX_CLAIMS} DISTINCT, checkable factual claims from the transcript.

Rules:
- Skip opinions, predictions, jokes, vague statements, and claims that cannot be checked against public sources.
- Make each claim self-contained: replace pronouns and "this" with the actual subject.
- Preserve numbers, dates, names, and units exactly.
- If the transcript has timestamps like [00:42] or 00:42, put the nearest timestamp in "timestamp"; otherwise use an empty string.
- Do not fact-check or judge the claims here.

Return ONLY valid JSON in this shape:
{"claims":[{"claim":"...","timestamp":"00:42"}]}`;

  const raw = await callText(system, transcript, apiKey);
  const parsed = parseJsonReply(raw);
  const list = Array.isArray(parsed)
    ? parsed
    : parsed && Array.isArray(parsed.claims)
      ? parsed.claims
      : [];
  const seen = new Set();
  const claims = [];
  for (const item of list) {
    const claim = String((item && item.claim) || "").trim();
    if (!claim) continue;
    const key = claim.toLowerCase().replace(/\s+/g, " ");
    if (seen.has(key)) continue;
    seen.add(key);
    let timestamp = String((item && item.timestamp) || "").trim();
    timestamp = timestamp.replace(/^\[|\]$/g, "").slice(0, 18);
    claims.push({ claim, timestamp });
    if (claims.length >= CFG.MAX_CLAIMS) break;
  }
  return claims;
}

/* ---------- Exa search ---------- */

function parseMcpResponse(raw) {
  const text = String(raw || "").trim();
  if (!text) throw new Error("Search returned an empty response.");
  if (text.startsWith("{") || text.startsWith("[")) {
    try {
      const data = JSON.parse(text);
      if (Array.isArray(data)) {
        return data.find((entry) => entry && (entry.result || entry.error)) || data[0];
      }
      return data;
    } catch {
      /* try SSE */
    }
  }
  const events = [];
  for (const block of text.split(/\r?\n\r?\n/)) {
    const dataLines = [];
    for (const line of block.split(/\r?\n/)) {
      if (line.startsWith("data:")) dataLines.push(line.slice(5).replace(/^ /, ""));
    }
    if (!dataLines.length) continue;
    const joined = dataLines.join("\n").trim();
    if (!joined || joined === "[DONE]") continue;
    try {
      events.push(JSON.parse(joined));
    } catch {
      /* ignore malformed event */
    }
  }
  if (!events.length) {
    for (const line of text.split(/\r?\n/)) {
      if (!line.startsWith("data:")) continue;
      const value = line.slice(5).trim();
      if (!value || value === "[DONE]") continue;
      try {
        events.push(JSON.parse(value));
      } catch {
        /* ignore malformed line */
      }
    }
  }
  if (events.length) {
    return events.find((entry) => entry && (entry.result || entry.error)) || events[events.length - 1];
  }
  throw new Error("Search returned an unreadable response.");
}

function safeUrl(raw) {
  const cleaned = String(raw || "").trim().replace(/[),.;]+$/g, "");
  try {
    const url = new URL(cleaned);
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : "";
  } catch {
    return "";
  }
}

function parseExaSources(content) {
  const blocks = String(content || "")
    .split(/\r?\n\s*---\s*\r?\n/)
    .map((block) => block.trim())
    .filter(Boolean);
  const sources = [];
  const seen = new Set();

  for (const block of blocks) {
    const urlMatch = block.match(/^URL:\s*(https?:\/\/\S+)/m);
    if (!urlMatch) continue;
    const url = safeUrl(urlMatch[1]);
    if (!url || seen.has(url)) continue;
    seen.add(url);
    const titleMatch = block.match(/^Title:\s*(.+)$/m);
    let title = titleMatch ? titleMatch[1].trim() : "";
    let host = "";
    try {
      host = new URL(url).hostname.replace(/^www\./, "");
    } catch {
      host = "";
    }
    if (!title) title = host || "Untitled source";
    let snippet = "";
    const highlightIndex = block.search(/^Highlights:\s*$/m);
    if (highlightIndex >= 0) {
      snippet = block.slice(highlightIndex).replace(/^Highlights:\s*/m, "").trim();
    } else {
      snippet = block;
    }
    sources.push({
      title: title.slice(0, 180),
      url,
      domain: host,
      snippet: snippet.slice(0, 1200),
    });
    if (sources.length >= CFG.EXA_RESULTS) break;
  }

  if (!sources.length && content) {
    const urls = String(content).match(/https?:\/\/[^\s<>"')]+/g) || [];
    for (const candidate of urls) {
      const url = safeUrl(candidate);
      if (!url || seen.has(url)) continue;
      seen.add(url);
      let host = "";
      try {
        host = new URL(url).hostname.replace(/^www\./, "");
      } catch {
        host = "";
      }
      sources.push({
        title: host || "Source",
        url,
        domain: host,
        snippet: String(content).slice(0, 500),
      });
      if (sources.length >= CFG.EXA_RESULTS) break;
    }
  }
  return sources;
}

async function searchExa(claim, apiKey) {
  const response = await fetch(CFG.EXA_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: Date.now(),
      method: "tools/call",
      params: {
        name: "web_search_exa",
        arguments: { query: claim, numResults: CFG.EXA_RESULTS },
      },
    }),
  });
  const raw = await response.text();
  if (!response.ok) throw errorFromResponse(response.status, raw);
  const payload = parseMcpResponse(raw);
  if (payload && payload.error) {
    throw new Error(
      (payload.error && payload.error.message) || "Search service returned an error."
    );
  }
  const content = payload && payload.result && Array.isArray(payload.result.content)
    ? payload.result.content
        .filter((part) => part && part.type === "text" && typeof part.text === "string")
        .map((part) => part.text)
        .join("\n\n")
    : "";
  return parseExaSources(content);
}

/* ---------- Verdict ---------- */

function normalizeVerdict(value) {
  const verdict = String(value || "").trim().toLowerCase();
  return VERDICT_ORDER.includes(verdict) ? verdict : "unverifiable";
}

function buildVerdictUser(claim, sources) {
  const evidence = sources
    .map((source, index) => {
      return `[${index + 1}] ${source.title}
URL: ${source.url}
Source: ${source.domain}
Excerpt: ${(source.snippet || "No excerpt available.").slice(0, 900)}`;
    })
    .join("\n\n");
  return `CLAIM:
${claim}

EVIDENCE:
${evidence}`;
}

async function checkClaim(card, apiKey) {
  const sources = await searchExa(card.claim, apiKey);
  if (!sources.length) {
    return {
      ...card,
      verdict: "unverifiable",
      explanation: "The web search returned no usable sources for this claim.",
      sources: [],
      fallbackSources: false,
      allSourceCount: 0,
    };
  }

  const system = `You are a careful, skeptical fact-checker. Decide a claim's verdict using ONLY the numbered evidence provided. Do not use outside knowledge.

Verdicts:
- "supported": the evidence clearly agrees with the claim.
- "contradicted": the evidence clearly shows the claim is false.
- "mixed": reliable evidence conflicts, or the claim is only partly true.
- "unverifiable": the evidence does not address the claim or is too weak to decide.

Rules:
- Explain the verdict in 2-3 plain sentences. Mention specifics from the evidence when useful.
- Cite sources only by their numbers in brackets, as integers in "citations". Never output URLs.
- For supported, contradicted, or mixed, cite at least one source.
- If the evidence is irrelevant or insufficient, choose "unverifiable" and citations may be [].
- Do not invent facts beyond the evidence.

Return ONLY valid JSON:
{"verdict":"supported|contradicted|mixed|unverifiable","explanation":"...","citations":[1]}`;

  const raw = await callText(system, buildVerdictUser(card.claim, sources), apiKey);
  const parsed = parseJsonReply(raw);
  const verdict = normalizeVerdict(parsed && parsed.verdict);
  let explanation = String((parsed && parsed.explanation) || "").trim();
  if (!explanation) explanation = "The evidence was weighed, but the model did not provide an explanation.";
  explanation = explanation.slice(0, 1200);

  let citations = Array.isArray(parsed && parsed.citations) ? parsed.citations : [];
  citations = citations
    .map((value) => Number(value))
    .filter((value) => Number.isInteger(value) && value >= 1 && value <= sources.length);
  citations = [...new Set(citations)];

  let cited = citations.map((index) => sources[index - 1]).filter(Boolean);
  let fallbackSources = false;
  if (!cited.length) {
    cited = sources.slice(0, 2);
    fallbackSources = true;
  }

  return {
    ...card,
    verdict,
    explanation,
    sources: cited,
    fallbackSources,
    allSourceCount: sources.length,
  };
}

/* ---------- Rendering ---------- */

function sourceList(card) {
  const label = document.createElement("p");
  label.className = "source-label";
  label.textContent = card.fallbackSources ? "Search results reviewed" : "Sources";
  const list = document.createElement("ul");
  list.className = "source-list";
  card.sources.forEach((source, index) => {
    const item = document.createElement("li");
    const number = document.createElement("span");
    number.className = "source-index";
    number.textContent = String(index + 1);
    const copy = document.createElement("div");
    copy.className = "source-copy";
    const link = document.createElement("a");
    link.href = source.url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = source.title || source.domain || "Source";
    const domain = document.createElement("span");
    domain.textContent = source.domain || "";
    copy.append(link, domain);
    item.append(number, copy);
    list.appendChild(item);
  });
  return [label, list];
}

function makeStamp(label, className) {
  const stamp = document.createElement("span");
  stamp.className = `stamp ${className}`;
  stamp.textContent = label;
  return stamp;
}

function renderCard(card, index) {
  const article = document.createElement("article");
  article.className = `claim-card ${card.status === "done" ? card.verdict : card.status}`;

  const top = document.createElement("div");
  top.className = "claim-top";

  if (card.timestamp) {
    const time = document.createElement("span");
    time.className = "claim-time";
    time.textContent = card.timestamp;
    top.appendChild(time);
  } else {
    const spacer = document.createElement("span");
    top.appendChild(spacer);
  }

  if (card.status === "pending") {
    top.appendChild(makeStamp("Searching", "pending"));
    const title = document.createElement("h3");
    title.className = "claim-text";
    title.textContent = card.claim;
    article.append(top, title);
    for (const width of ["is-title", "", "is-short"]) {
      const line = document.createElement("div");
      line.className = `skeleton-line ${width}`.trim();
      article.appendChild(line);
    }
    const note = document.createElement("p");
    note.className = "pending-note";
    note.textContent = "Searching the web and weighing the evidence…";
    article.appendChild(note);
    return article;
  }

  if (card.status === "error") {
    top.appendChild(makeStamp("Check failed", "contradicted"));
    const title = document.createElement("h3");
    title.className = "claim-text";
    title.textContent = card.claim;
    const message = document.createElement("p");
    message.className = "error-message";
    message.textContent = card.error || "This claim could not be checked.";
    const retry = document.createElement("button");
    retry.type = "button";
    retry.className = "ghost-btn";
    retry.dataset.retry = String(index);
    retry.textContent = "Retry this claim";
    article.append(top, title, message, retry);
    return article;
  }

  top.appendChild(makeStamp(VERDICT_LABELS[card.verdict] || "Unverifiable", card.verdict));
  const title = document.createElement("h3");
  title.className = "claim-text";
  title.textContent = card.claim;
  const explanation = document.createElement("p");
  explanation.className = "claim-explain";
  explanation.textContent = card.explanation;
  article.append(top, title, explanation);
  if (card.sources && card.sources.length) {
    article.append(...sourceList(card));
  }
  return article;
}

function renderResults() {
  els.results.replaceChildren();
  state.cards.forEach((card, index) => {
    els.results.appendChild(renderCard(card, index));
  });
}

function updateSummary() {
  const total = state.cards.length;
  const done = state.cards.filter((card) => card.status === "done").length;
  const pending = state.cards.filter((card) => card.status === "pending").length;
  const errors = state.cards.filter((card) => card.status === "error").length;

  if (!total) {
    els.resultsSummary.textContent = "";
  } else {
    const parts = [];
    if (done > 0) parts.push(`${done} of ${total} checked`);
    else parts.push(`${total} claim${total === 1 ? "" : "s"}`);
    const counts = { supported: 0, contradicted: 0, mixed: 0, unverifiable: 0 };
    state.cards.forEach((card) => {
      if (card.status === "done" && counts[card.verdict] !== undefined) counts[card.verdict]++;
    });
    VERDICT_ORDER.forEach((verdict) => {
      if (counts[verdict]) parts.push(`${counts[verdict]} ${verdict}`);
    });
    if (pending) parts.push(`${pending} checking`);
    if (errors) parts.push(`${errors} failed`);
    els.resultsSummary.textContent = parts.join(" · ");
  }

  els.resultsNote.hidden = !state.trimmed;
  if (state.trimmed) {
    els.resultsNote.textContent =
      "The recording was trimmed to its first 18,000 characters before claim extraction.";
  }

  const hasDone = state.cards.some((card) => card.status === "done");
  els.copyBtn.disabled = state.busy || !hasDone;

  if (state.busy) {
    els.deskMeta.textContent = "Desk is live";
  } else if (total) {
    els.deskMeta.textContent = `${done}/${total} checked`;
  } else {
    els.deskMeta.textContent = "Waiting for a recording";
  }
}

/* ---------- Main check flow ---------- */

async function runCheck() {
  if (state.busy) return;
  clearNotice();
  const text = els.transcriptInput.value.trim();
  if (state.mode === "transcript" && !text) {
    showNotice("Add a transcript first", "Paste the passage you want checked, or switch to Audio / video and upload a recording.");
    return;
  }
  if (state.mode === "audio" && !state.file) {
    showNotice("Add a recording first", "Choose an audio or video file, or switch to Transcript and paste one.");
    return;
  }
  if (!state.apiKey) {
    showNotice("Connect Pollinations first", "Use the Connect Pollinations button at the top. Your balance is billed only for the calls you run.");
    return;
  }

  const runId = ++state.runId;
  const apiKey = state.apiKey;
  state.busy = true;
  state.cards = [];
  state.sourceLabel = state.mode === "audio" ? state.file.name : "Pasted transcript";
  state.trimmed = false;

  els.emptyState.hidden = true;
  els.notice.hidden = true;
  els.resultsHead.hidden = true;
  els.resultsSummary.textContent = "";
  els.resultsNote.hidden = true;
  els.results.replaceChildren();
  els.copyBtn.disabled = true;
  els.deskMeta.textContent = "Desk is live";
  syncControls();

  try {
    let transcript = text;
    if (state.mode === "audio") {
      setStatus(
        `Transcribing ${state.file.name}…`,
        "Sending the recording to openai/whisper-large-v3 using your Pollinations balance.",
        null
      );
      transcript = await transcribe(state.file, apiKey);
      if (runId !== state.runId) return;
      if (transcript.length > CFG.MAX_TRANSCRIPT_CHARS) {
        transcript = transcript.slice(0, CFG.MAX_TRANSCRIPT_CHARS);
        state.trimmed = true;
      }
    }

    setStatus(
      "Reading the transcript…",
      "Finding up to five claims that can be checked against public sources.",
      null
    );
    const claims = await extractClaims(transcript, apiKey);
    if (runId !== state.runId) return;

    if (!claims.length) {
      hideStatus();
      showNotice(
        "No checkable claims found",
        "The passage may be opinion, music, or too short. Try a section with names, dates, numbers, or events.",
        "info"
      );
      els.deskMeta.textContent = "No claims found";
      return;
    }

    state.cards = claims.map((claim, index) => ({
      ...claim,
      id: index,
      status: "pending",
    }));
    renderResults();
    updateSummary();
    els.resultsHead.hidden = false;

    let done = 0;
    let nextIndex = 0;
    setStatus(
      `Checking ${claims.length} claim${claims.length === 1 ? "" : "s"}…`,
      "Each claim gets one live web search and an evidence-only verdict.",
      0
    );

    const worker = async () => {
      while (true) {
        if (runId !== state.runId) return;
        const index = nextIndex++;
        if (index >= state.cards.length) return;
        const card = state.cards[index];
        try {
          const result = await checkClaim(card, apiKey);
          if (runId !== state.runId) return;
          state.cards[index] = { ...result, id: index, status: "done" };
        } catch (error) {
          if (runId !== state.runId) return;
          state.cards[index] = {
            ...card,
            id: index,
            status: "error",
            error: friendlyError(error),
          };
        }
        done++;
        renderResults();
        updateSummary();
        setStatus(
          `Checking ${claims.length} claim${claims.length === 1 ? "" : "s"}…`,
          `${done} of ${claims.length} checked.`,
          Math.round((done / claims.length) * 100)
        );
      }
    };

    await Promise.all(
      Array.from({ length: Math.min(CFG.CONCURRENCY, state.cards.length) }, () => worker())
    );
    if (runId !== state.runId) return;
    hideStatus();
    updateSummary();
  } catch (error) {
    if (runId !== state.runId) return;
    hideStatus();
    showNotice("Could not finish the check", friendlyError(error), "error");
    if (!state.cards.length) {
      els.emptyState.hidden = false;
      els.resultsHead.hidden = true;
    }
  } finally {
    if (runId === state.runId) {
      state.busy = false;
      syncControls();
    }
  }
}

async function retryClaim(index) {
  if (state.busy) return;
  const card = state.cards[index];
  if (!card || card.status !== "error" || !state.apiKey) return;
  const runId = state.runId;
  state.busy = true;
  state.cards[index] = { ...card, status: "pending", error: null };
  renderResults();
  updateSummary();
  syncControls();
  try {
    const result = await checkClaim(card, state.apiKey);
    if (runId !== state.runId) return;
    state.cards[index] = { ...result, id: index, status: "done" };
  } catch (error) {
    if (runId !== state.runId) return;
    state.cards[index] = {
      ...card,
      id: index,
      status: "error",
      error: friendlyError(error),
    };
  }
  if (runId !== state.runId) return;
  renderResults();
  state.busy = false;
  updateSummary();
  syncControls();
}

/* ---------- Report & reset ---------- */

function buildReport() {
  const lines = [
    "# Check the Tape — claim check",
    "",
    `Source: ${state.sourceLabel || "Transcript"}`,
    `Date: ${new Date().toISOString().slice(0, 10)}`,
    "",
  ];
  state.cards.forEach((card, index) => {
    lines.push(`## ${index + 1}. ${card.claim}`);
    if (card.status === "done") {
      lines.push(`**Verdict:** ${VERDICT_LABELS[card.verdict] || "Unverifiable"}`);
      lines.push(card.explanation);
      if (card.sources && card.sources.length) {
        lines.push("", card.fallbackSources ? "Search results reviewed:" : "Sources:");
        card.sources.forEach((source, sourceIndex) => {
          lines.push(`${sourceIndex + 1}. [${source.title || source.domain}](${source.url}) — ${source.domain || ""}`);
        });
      }
    } else if (card.status === "error") {
      lines.push(`**Could not check:** ${card.error || "Unknown error"}`);
    } else {
      lines.push("**Status:** Still checking");
    }
    lines.push("");
  });
  lines.push("AI-assisted; open the sources and verify. Built with Pollinations.");
  return lines.join("\n");
}

async function copyReport() {
  const report = buildReport();
  let copied = false;
  try {
    await navigator.clipboard.writeText(report);
    copied = true;
  } catch {
    const area = document.createElement("textarea");
    area.value = report;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    try {
      copied = document.execCommand("copy");
    } catch {
      copied = false;
    }
    area.remove();
  }
  if (!copied) {
    showNotice("Could not copy automatically", "Select the findings on the board and copy them manually.", "info");
    return;
  }
  const previous = els.copyBtn.textContent;
  els.copyBtn.textContent = "Copied";
  window.setTimeout(() => {
    els.copyBtn.textContent = previous;
  }, 1600);
}

function clearResults() {
  state.runId++;
  state.busy = false;
  state.cards = [];
  state.sourceLabel = "";
  state.trimmed = false;
  els.results.replaceChildren();
  els.resultsHead.hidden = true;
  els.resultsSummary.textContent = "";
  els.resultsNote.hidden = true;
  els.statusBox.hidden = true;
  els.notice.hidden = true;
  els.notice.replaceChildren();
  els.emptyState.hidden = false;
  els.deskMeta.textContent = "Waiting for a recording";
  hideStatus();
  syncControls();
}

/* ---------- Event wiring ---------- */

els.connect?.addEventListener("change", syncConnection);

els.modeTranscript.addEventListener("click", () => setMode("transcript"));
els.modeAudio.addEventListener("click", () => setMode("audio"));

els.transcriptInput.addEventListener("input", () => {
  updateCharCount();
  syncControls();
});

els.sampleBtn.addEventListener("click", () => {
  if (state.busy) return;
  setMode("transcript");
  els.transcriptInput.value = SAMPLE_TRANSCRIPT;
  updateCharCount();
  clearNotice();
  syncControls();
  els.transcriptInput.focus();
});

els.checkBtn.addEventListener("click", runCheck);

els.mediaInput.addEventListener("change", () => {
  const file = els.mediaInput.files && els.mediaInput.files[0];
  if (file) acceptFile(file);
});

els.removeFileBtn.addEventListener("click", clearFile);

els.dropZone.addEventListener("click", () => {
  if (!state.busy) els.mediaInput.click();
});

els.dropZone.addEventListener("keydown", (event) => {
  if (state.busy) return;
  if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    els.mediaInput.click();
  }
});

els.dropZone.addEventListener("dragover", (event) => {
  if (state.busy) return;
  event.preventDefault();
  els.dropZone.classList.add("is-drag");
});

els.dropZone.addEventListener("dragleave", () => {
  els.dropZone.classList.remove("is-drag");
});

els.dropZone.addEventListener("drop", (event) => {
  event.preventDefault();
  els.dropZone.classList.remove("is-drag");
  if (state.busy) return;
  const file = event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0];
  if (file) acceptFile(file);
});

els.results.addEventListener("click", (event) => {
  if (!(event.target instanceof Element)) return;
  const button = event.target.closest("[data-retry]");
  if (!button) return;
  const index = Number(button.dataset.retry);
  if (Number.isInteger(index)) retryClaim(index);
});

els.copyBtn.addEventListener("click", copyReport);
els.clearBtn.addEventListener("click", clearResults);

setMode("transcript");
updateCharCount();
syncConnection();
window.setTimeout(syncConnection, 600);
window.setTimeout(syncConnection, 1800);
