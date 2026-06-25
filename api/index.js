import http from "node:http";
import { readFile, mkdir, appendFile } from "node:fs/promises";
import { createReadStream, existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import crypto from "node:crypto";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const publicDir = path.join(__dirname, "../public");
const dataDir = path.join(__dirname, "../data");
const logFile = path.join(dataDir, "search-log.jsonl");
const env = loadEnv(path.join(__dirname, "../.env"));

const PORT = Number(process.env.PORT || env.PORT || 4173);
const GEMINI_API_KEY = process.env.GEMINI_API_KEY || env.GEMINI_API_KEY;
const GEMINI_MODEL = process.env.GEMINI_MODEL || env.GEMINI_MODEL || "gemini-3.5-flash";
const GEMINI_FALLBACK_MODELS = parseModelList(
  process.env.GEMINI_FALLBACK_MODELS || env.GEMINI_FALLBACK_MODELS,
  ["gemini-3.1-flash-lite", "gemini-2.5-flash-lite", "gemini-2.5-flash"]
);
const GEMINI_MODELS = unique([GEMINI_MODEL, ...GEMINI_FALLBACK_MODELS]);
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || env.ADMIN_PASSWORD || "";
const MAX_QUERY_LENGTH = 800;

const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".svg": "image/svg+xml; charset=utf-8",
  ".png": "image/png"
};

const handler = async (req, res) => {
  try {
    const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);

    if (req.method === "GET" && url.pathname === "/api/health") {
      return sendJson(res, 200, {
        ok: true,
        hasGeminiKey: Boolean(GEMINI_API_KEY),
        model: GEMINI_MODEL,
        fallbackModels: GEMINI_FALLBACK_MODELS
      });
    }

    if (req.method === "POST" && url.pathname === "/api/explain") {
      return handleExplain(req, res);
    }

    if (req.method === "POST" && url.pathname === "/api/admin/stats") {
      return handleAdminStats(req, res);
    }

    if (req.method === "GET" && url.pathname === "/api/tts") {
      return handleTTS(req, res, url);
    }

    if (req.method === "GET") {
      return serveStatic(url.pathname, res);
    }

    return sendJson(res, 405, { error: "허용되지 않는 요청입니다." });
  } catch (error) {
    console.error(error);
    return sendJson(res, 500, { error: "서버에서 문제가 생겼습니다." });
  }
};

export default handler;

if (process.env.NODE_ENV !== "production" && !process.env.VERCEL) {
  const server = http.createServer(handler);
  server.listen(PORT, () => {
    console.log(`Child Voca is running at http://localhost:${PORT}`);
  });
}

async function handleExplain(req, res) {
  if (!GEMINI_API_KEY || GEMINI_API_KEY === "your_gemini_api_key_here") {
    return sendJson(res, 500, {
      error: "GEMINI_API_KEY가 설정되어 있지 않습니다. .env 파일에 키를 넣어 주세요."
    });
  }

  const body = await readJsonBody(req);
  const rawQuery = String(body.query || "").trim();

  if (!rawQuery) {
    return sendJson(res, 400, { error: "검색할 단어나 문장을 입력해 주세요." });
  }

  if (rawQuery.length > MAX_QUERY_LENGTH) {
    return sendJson(res, 400, { error: `${MAX_QUERY_LENGTH}자 이하로 입력해 주세요.` });
  }

  const startedAt = Date.now();
  const prompt = makePrompt(rawQuery);
  const logBase = {
    id: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
    query: rawQuery,
    mode: "auto",
    detectedLanguage: detectLanguage(rawQuery),
    model: GEMINI_MODEL
  };

  try {
    const geminiResult = await callGemini(prompt);
    const answer = normalizeAnswer(geminiResult.text);
    const elapsedMs = Date.now() - startedAt;

    await writeSearchLog({
      ...logBase,
      answerType: answer.type || "unknown",
      model: geminiResult.model,
      elapsedMs,
      success: true
    });

    return sendJson(res, 200, {
      answer,
      model: geminiResult.model,
      elapsedMs
    });
  } catch (error) {
    const elapsedMs = Date.now() - startedAt;
    await writeSearchLog({
      ...logBase,
      answerType: "error",
      elapsedMs,
      success: false,
      error: publicErrorMessage(error)
    });

    return sendJson(res, 502, { error: publicErrorMessage(error) });
  }
}

async function handleAdminStats(req, res) {
  const body = await readJsonBody(req);
  const password = String(body.password || "");

  if (!ADMIN_PASSWORD || ADMIN_PASSWORD === "change-this-admin-password") {
    return sendJson(res, 403, {
      error: "ADMIN_PASSWORD를 .env 파일에서 먼저 설정해 주세요."
    });
  }

  if (!safeEqual(password, ADMIN_PASSWORD)) {
    return sendJson(res, 401, { error: "관리자 비밀번호가 맞지 않습니다." });
  }

  const entries = await readSearchLogs();
  const stats = summarizeLogs(entries);
  return sendJson(res, 200, stats);
}

async function handleTTS(req, res, url) {
  const text = url.searchParams.get("text");
  if (!text) {
    return sendJson(res, 400, { error: "text parameter is required" });
  }

  try {
    const ttsUrl = `https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=en&q=${encodeURIComponent(text)}`;
    const response = await fetch(ttsUrl, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
        "Referer": "https://translate.google.com/"
      }
    });

    if (!response.ok) {
      throw new Error(`Google TTS API failed with status ${response.status}`);
    }

    res.writeHead(200, {
      "Content-Type": "audio/mpeg",
      "Cache-Control": "public, max-age=86400"
    });

    const arrayBuffer = await response.arrayBuffer();
    res.end(Buffer.from(arrayBuffer));
  } catch (error) {
    console.error("TTS Error:", error);
    return sendJson(res, 500, { error: "TTS generation failed" });
  }
}

async function callGemini(prompt) {
  let lastError;

  for (const model of GEMINI_MODELS) {
    try {
      const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": GEMINI_API_KEY
        },
        body: JSON.stringify({
          systemInstruction: {
            parts: [
              {
                text:
                  "You are a careful elementary-school vocabulary helper for Korean children. Answer only in Korean. Keep explanations age-appropriate, warm, concise, and safe."
              }
            ]
          },
          contents: [
            {
              role: "user",
              parts: [{ text: prompt }]
            }
          ],
          generationConfig: {
            temperature: 0.3,
            responseMimeType: "application/json"
          }
        })
      });

      const payload = await response.json().catch(() => ({}));

      if (!response.ok) {
        const message = payload?.error?.message || "Gemini API 호출에 실패했습니다.";
        const error = new Error(message);
        error.status = response.status;
        error.model = model;
        throw error;
      }

      const text = extractGeminiText(payload);
      if (!text) {
        const error = new Error("Gemini 응답에서 설명을 찾지 못했습니다.");
        error.model = model;
        throw error;
      }

      return { text, raw: payload, model };
    } catch (error) {
      lastError = error;
      if (!isRetryableGeminiError(error) || model === GEMINI_MODELS.at(-1)) {
        throw error;
      }
      console.warn(`Gemini model ${model} failed; retrying with fallback.`, error.message);
    }
  }

  throw lastError || new Error("Gemini API 호출에 실패했습니다.");
}

function makePrompt(query) {
  return `
아래 입력을 초등학생이 이해할 수 있게 도와줘.

입력:
${query}

해야 할 일:
1. 입력이 영어 단어 또는 영어 문장이면 한국어로 자연스럽게 번역하고, 초등학생 눈높이로 뜻을 설명해.
2. 입력이 한국어 단어 또는 한국어 문장이면 영어로 어떻게 말하는지 알려주고, 한국어로도 뜻과 쓰임을 추가 설명해.
3. 예문은 영어 문장 2개를 만들고, 각 예문의 쉬운 한국어 풀이를 붙여줘.
4. 듣기 버튼에 사용할 수 있도록 영어 단어/문장만 들어 있는 englishText와 examples[].speakText를 채워줘.
5. 아이가 따라 말하기 좋은 한 줄 요약을 넣어줘.
6. 모르는 내용은 지어내지 말고 조심스럽게 말해.

반드시 JSON만 출력해. 마크다운 코드블록은 쓰지 마.
형식:
{
  "type": "english_word | english_sentence | korean_word | korean_sentence | unknown",
  "inputLanguage": "english | korean | mixed | unknown",
  "title": "검색한 핵심 단어 또는 짧은 제목",
  "englishText": "듣기 버튼으로 재생할 영어 단어 또는 영어 문장. 한국어 입력이면 자연스러운 영어 표현",
  "translation": "영어 입력이면 쉬운 한국어 번역. 한국어 입력이면 자연스러운 영어 표현",
  "simpleMeaning": "초등학생이 이해할 수 있는 한국어 뜻 설명",
  "examples": [
    {"text": "영어 예문", "speakText": "재생할 영어 예문", "meaning": "예문의 쉬운 한국어 풀이"},
    {"text": "영어 예문", "speakText": "재생할 영어 예문", "meaning": "예문의 쉬운 한국어 풀이"}
  ],
  "similarWords": ["비슷하거나 함께 알면 좋은 말 1", "비슷하거나 함께 알면 좋은 말 2"],
  "childSummary": "아이에게 남길 한 줄 요약",
  "caution": "주의할 점이 있으면 짧게, 없으면 빈 문자열"
}
`;
}

function extractGeminiText(payload) {
  if (typeof payload.output_text === "string") {
    return payload.output_text;
  }

  const pieces = [];
  const collect = (value) => {
    if (!value) return;
    if (typeof value === "string") {
      pieces.push(value);
      return;
    }
    if (Array.isArray(value)) {
      value.forEach(collect);
      return;
    }
    if (typeof value === "object") {
      if (typeof value.text === "string") pieces.push(value.text);
      if (value.type === "text" && typeof value.content === "string") pieces.push(value.content);
      Object.keys(value).forEach((key) => {
        if (key === "text") return;
        if (["steps", "content", "output", "parts", "candidates", "message", "delta"].includes(key)) collect(value[key]);
      });
    }
  };

  collect(payload.steps || payload.output || payload.candidates);
  return pieces.join("\n").trim();
}

function normalizeAnswer(text) {
  const jsonText = text
    .trim()
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/```$/i, "")
    .trim();

  try {
    const parsed = JSON.parse(jsonText);
    return {
      type: stringOrEmpty(parsed.type),
      inputLanguage: stringOrEmpty(parsed.inputLanguage),
      title: stringOrEmpty(parsed.title),
      englishText: stringOrEmpty(parsed.englishText),
      simpleMeaning: stringOrEmpty(parsed.simpleMeaning),
      translation: stringOrEmpty(parsed.translation),
      examples: Array.isArray(parsed.examples)
        ? parsed.examples.slice(0, 3).map((example) => ({
            text: stringOrEmpty(example.text),
            speakText: stringOrEmpty(example.speakText || example.text),
            meaning: stringOrEmpty(example.meaning)
          }))
        : [],
      similarWords: Array.isArray(parsed.similarWords)
        ? parsed.similarWords.slice(0, 5).map(stringOrEmpty).filter(Boolean)
        : [],
      childSummary: stringOrEmpty(parsed.childSummary),
      caution: stringOrEmpty(parsed.caution)
    };
  } catch {
    return {
      type: "unknown",
      inputLanguage: "unknown",
      title: "설명",
      englishText: "",
      simpleMeaning: text.trim(),
      translation: "",
      examples: [],
      similarWords: [],
      childSummary: "",
      caution: ""
    };
  }
}

function stringOrEmpty(value) {
  return typeof value === "string" ? value.trim() : "";
}

function detectLanguage(query) {
  const hasHangul = /[가-힣]/.test(query);
  const hasEnglish = /[A-Za-z]/.test(query);
  if (hasHangul && hasEnglish) return "mixed";
  if (hasHangul) return "ko";
  if (hasEnglish) return "en";
  return "unknown";
}

async function writeSearchLog(entry) {
  if (process.env.VERCEL) {
    console.log("Vercel environment detected. Skipping file write:", entry);
    return;
  }
  await mkdir(dataDir, { recursive: true });
  await appendFile(logFile, `${JSON.stringify(entry)}\n`, "utf8");
}

async function readSearchLogs() {
  if (!existsSync(logFile)) return [];
  const content = await readFile(logFile, "utf8");
  return content
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      try {
        return JSON.parse(line);
      } catch {
        return null;
      }
    })
    .filter(Boolean);
}

function summarizeLogs(entries) {
  const byQuery = new Map();
  const byDay = new Map();
  const byLanguage = new Map();
  const recent = [...entries].reverse().slice(0, 50);

  for (const entry of entries) {
    const queryKey = String(entry.query || "").trim();
    if (queryKey) {
      const current = byQuery.get(queryKey) || {
        query: queryKey,
        count: 0,
        lastSearchedAt: entry.createdAt,
        language: entry.detectedLanguage || "unknown"
      };
      current.count += 1;
      current.lastSearchedAt = entry.createdAt;
      byQuery.set(queryKey, current);
    }

    const day = String(entry.createdAt || "").slice(0, 10) || "unknown";
    byDay.set(day, (byDay.get(day) || 0) + 1);
    const language = entry.detectedLanguage || "unknown";
    byLanguage.set(language, (byLanguage.get(language) || 0) + 1);
  }

  return {
    total: entries.length,
    topQueries: [...byQuery.values()].sort((a, b) => b.count - a.count).slice(0, 30),
    byDay: [...byDay.entries()].map(([date, count]) => ({ date, count })).slice(-30),
    byLanguage: [...byLanguage.entries()].map(([language, count]) => ({ language, count })),
    recent
  };
}

async function serveStatic(requestPath, res) {
  const normalizedPath = requestPath === "/" ? "/index.html" : decodeURIComponent(requestPath);
  const safePath = path.normalize(normalizedPath).replace(/^(\.\.[/\\])+/, "");
  const filePath = path.join(publicDir, safePath);

  if (!filePath.startsWith(publicDir)) {
    return sendJson(res, 403, { error: "접근할 수 없습니다." });
  }

  if (!existsSync(filePath)) {
    return sendJson(res, 404, { error: "파일을 찾을 수 없습니다." });
  }

  const ext = path.extname(filePath);
  const shouldRevalidate = [".html", ".js", ".css", ".webmanifest"].includes(ext);
  res.writeHead(200, {
    "Content-Type": mimeTypes[ext] || "application/octet-stream",
    "Cache-Control": shouldRevalidate ? "no-cache" : "public, max-age=3600"
  });
  createReadStream(filePath).pipe(res);
}

async function readJsonBody(req) {
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(chunk);
    if (Buffer.concat(chunks).length > 1_000_000) {
      throw new Error("요청이 너무 큽니다.");
    }
  }

  const text = Buffer.concat(chunks).toString("utf8");
  if (!text) return {};
  return JSON.parse(text);
}

function sendJson(res, status, payload) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });
  res.end(JSON.stringify(payload));
}

function safeEqual(a, b) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
}

function publicErrorMessage(error) {
  const message = error instanceof Error ? error.message : "Gemini API 호출에 실패했습니다.";
  if (/api key|apikey|x-goog-api-key/i.test(message)) {
    return "Gemini API 키를 확인해 주세요.";
  }
  return message;
}

function isRetryableGeminiError(error) {
  const status = Number(error?.status || 0);
  const message = String(error?.message || "");
  if ([408, 429, 500, 502, 503, 504].includes(status)) {
    return !/quota|billing|permission|api key/i.test(message);
  }
  return /high demand|overload|unavailable|temporary|temporarily|try again later/i.test(message);
}

function parseModelList(value, fallback) {
  const source = value ? String(value).split(",") : fallback;
  return source.map((item) => String(item).trim()).filter(Boolean);
}

function unique(items) {
  return [...new Set(items.filter(Boolean))];
}

function loadEnv(filePath) {
  if (!existsSync(filePath)) return {};

  const content = readFileSyncSafe(filePath);
  return content.split("\n").reduce((acc, line) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) return acc;
    const index = trimmed.indexOf("=");
    if (index === -1) return acc;
    const key = trimmed.slice(0, index).trim();
    const rawValue = trimmed.slice(index + 1).trim();
    acc[key] = rawValue.replace(/^["']|["']$/g, "");
    return acc;
  }, {});
}

function readFileSyncSafe(filePath) {
  try {
    return readFileSync(filePath, "utf8");
  } catch {
    return "";
  }
}
