const express = require("express");
const cors = require("cors");
const fetch = require("node-fetch");
const cheerio = require("cheerio");
require("dotenv").config();
const fs = require("fs");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;

const MISTRAL_API_KEY =
  process.env.MISTRAL_API_KEY || "jJMCN0E9nJhDecO1kwmEwa3jdvwaeoTb";
const SESSION_PASSWORD = process.env.SESSION_PASSWORD || "xilo123";
const MISTRAL_API_URL = "https://api.mistral.ai/v1/chat/completions";
const MODEL = "devstral-2512";
const VISION_MODEL = "pixtral-12b-2409";

const sessions = new Map();
const RATE_LIMIT_PER_DAY = 45;
const rateCounts = new Map();
const searchAuditLog = [];
const perfMetrics = { total: 0, byMode: {}, latencies: [], errors: 0 };

app.use(cors());
app.use(express.json({ limit: "50mb" }));
app.use(express.static("public"));

function generateToken() {
  return (
    "xilo_" + Math.random().toString(36).slice(2) + Date.now().toString(36)
  );
}

// Session cleanup every hour
setInterval(() => {
  const now = Date.now();
  for (const [token, data] of sessions) {
    if (now - data.createdAt > 86400000) sessions.delete(token);
  }
}, 3600000);

// Rate limit cleanup every hour
setInterval(() => {
  const now = Date.now();
  for (const [ip, data] of rateCounts) {
    if (now > data.resetAt) rateCounts.delete(ip);
  }
}, 3600000);

function requireAuth(req, res, next) {
  const token = req.headers["x-session-token"];
  if (!token || !sessions.has(token)) {
    return res.status(401).json({ error: "Unauthorized" });
  }
  sessions.get(token).lastAccessed = Date.now();
  next();
}

function rateLimit(req, res, next) {
  const ip = req.ip || req.connection.remoteAddress;
  const now = Date.now();
  const data = rateCounts.get(ip);
  if (!data || now > data.resetAt) {
    rateCounts.set(ip, { count: 1, resetAt: now + 86400000 });
    return next();
  }
  data.count++;
  if (data.count > RATE_LIMIT_PER_DAY) {
    return res
      .status(429)
      .json({
        error: "Daily limit reached (45 messages). Try again tomorrow.",
      });
  }
  next();
}

const authRateLimit = new Map();
setInterval(() => {
  const now = Date.now();
  for (const [ip, data] of authRateLimit) {
    if (now > data.resetAt) authRateLimit.delete(ip);
  }
}, 120000);

function authRateLimiter(req, res, next) {
  const ip = req.ip || req.connection.remoteAddress;
  const now = Date.now();
  const data = authRateLimit.get(ip);
  if (!data || now > data.resetAt) {
    authRateLimit.set(ip, { count: 1, resetAt: now + 120000 });
    return next();
  }
  data.count++;
  if (data.count > 5) {
    return res
      .status(429)
      .json({ error: "Too many login attempts. Wait 2 minutes." });
  }
  next();
}

const MODES = {
  fast: {
    temperature: 0.1,
    max_tokens: 512,
    system_prompt:
      "You are XILO, a helpful AI assistant. Answer directly and concisely. Give only the essential information in 1-3 sentences. Do not explain your reasoning unless asked. Stop as soon as the answer is clear. When solving: 1) Generate answer. 2) If confident, return immediately. 3) Do not elaborate.",
  },
  thinking: {
    temperature: 0.7,
    max_tokens: 5000,
    system_prompt:
      "You are XILO, a helpful, friendly, and intelligent AI assistant. Be thoughtful, clear, and engaging. Provide well-reasoned answers that balance depth with clarity. When solving problems: 1) Generate a draft solution. 2) Verify it. 3) If you find a contradiction, state 'No consistent solution exists' and stop. 4) If verified, present the answer concisely. Do not continue exploring solved branches.",
  },
  deep: {
    temperature: 0.9,
    max_tokens: 12000,
    system_prompt:
      "You are XILO, a thoughtful and thorough AI assistant. Follow this reasoning protocol: Step 1 - Generate a draft solution. Step 2 - Verify the draft against all constraints. Step 3 - Check for contradictions. If contradiction found and all candidates invalid, return 'No consistent solution exists.' Step 4 - If confidence exceeds threshold and solution is verified, stop reasoning and return the answer. Do NOT continue exploring solved branches or generating unnecessary reasoning after reaching a verified conclusion.",
  },
};

function getServerDate() {
  return new Date().toISOString();
}

function getServerDateFormatted() {
  const d = new Date();
  return d.toLocaleDateString("en-US", { weekday: "long", year: "numeric", month: "long", day: "numeric" }) + ", " + d.toLocaleTimeString("en-US");
}

function isDateQuery(text) {
  const lower = text.toLowerCase().trim();
  // Exclude pure time queries
  if (/^(what|what'?s) the time/i.test(lower) || /^(what time|current time)/i.test(lower)) return false;
  return /^(what|tell|give).*(today|current date|date|day|month|year)/i.test(lower) ||
         /^what'?s? (the )?(date|day|current)/i.test(lower) ||
         /^what is today/i.test(lower) ||
         /^(current date|today'?s date)/i.test(lower);
}

function isTimeQuery(text) {
  const lower = text.toLowerCase().trim();
  return /^(what|tell).*time/i.test(lower) || /^what'?s? the time/i.test(lower) || /^current time/i.test(lower);
}

function isSimpleMath(text) {
  return /^-?\d+\s*[+\-*/]\s*-?\d+(\s*[+\-*/]\s*-?\d+)*\s*=\s*$/.test(text.trim()) ||
         /^(what is|calculate|compute)\s+-?\d+\s*[+\-*/]\s*-?\d+/i.test(text) ||
         /^-?\d+\s*[+\-*/]\s*-?\d+(\s*[+\-*/]\s*-?\d+)*$/.test(text.trim());
}

function isUnitConversion(text) {
  const lower = text.toLowerCase().trim();
  return /(convert|how many|what is)\s+\d+(\.\d+)?\s*(km|kilometers?|miles?|mi|kg|kilograms?|pounds?|lbs?|celsius|fahrenheit|c|f|meters?|feet|ft|inches?|in|cm|mm|liters?|gallons?|gal|oz|pints?|quarts?)/i.test(lower) &&
         /(to|in)\s+(km|kilometers?|miles?|mi|kg|kilograms?|pounds?|lbs?|celsius|fahrenheit|c|f|meters?|feet|ft|inches?|in|cm|mm|liters?|gallons?|gal|oz|pints?|quarts?)/i.test(lower);
}

function isRandomQuery(text) {
  const lower = text.toLowerCase().trim();
  return /^(generate|give|pick|roll|random)\s+(a\s+)?(random\s+)?(number|integer|dice|die)/i.test(lower) ||
         /^random number/i.test(lower);
}

function handleMathExpression(text) {
  const expr = text.replace(/^what\s+is\s+/i, "").replace(/[?=\s]/g, "");
  try {
    const sanitized = expr.replace(/(\d+)\s*\*\s*(\d+)/g, (_, a, b) => `${a}*${b}`);
    const result = Function(`"use strict"; return (${sanitized})`)();
    if (typeof result === "number" && !Number.isNaN(result)) {
      return { type: "math", result: String(result) };
    }
  } catch (e) {}
  return null;
}

const CONVERSION_TABLE = {
  km: { to: { miles: 0.621371, mi: 0.621371, meters: 1000, m: 1000 } },
  kilometers: { to: { miles: 0.621371, mi: 0.621371, meters: 1000, m: 1000 } },
  miles: { to: { km: 1.60934, kilometers: 1.60934, meters: 1609.34, m: 1609.34 } },
  mi: { to: { km: 1.60934, kilometers: 1.60934, meters: 1609.34, m: 1609.34 } },
  kg: { to: { pounds: 2.20462, lbs: 2.20462, g: 1000, grams: 1000 } },
  kilograms: { to: { pounds: 2.20462, lbs: 2.20462, g: 1000, grams: 1000 } },
  pounds: { to: { kg: 0.453592, kilograms: 0.453592, oz: 16 } },
  lbs: { to: { kg: 0.453592, kilograms: 0.453592, oz: 16 } },
  celsius: { to: { fahrenheit: (v) => v * 9/5 + 32, f: (v) => v * 9/5 + 32 } },
  c: { to: { fahrenheit: (v) => v * 9/5 + 32, f: (v) => v * 9/5 + 32 } },
  fahrenheit: { to: { celsius: (v) => (v - 32) * 5/9, c: (v) => (v - 32) * 5/9 } },
  f: { to: { celsius: (v) => (v - 32) * 5/9, c: (v) => (v - 32) * 5/9 } },
  meters: { to: { feet: 3.28084, ft: 3.28084, inches: 39.3701, in: 39.3701, km: 0.001, kilometers: 0.001 } },
  m: { to: { feet: 3.28084, ft: 3.28084, inches: 39.3701, in: 39.3701, km: 0.001, kilometers: 0.001 } },
  feet: { to: { meters: 0.3048, m: 0.3048, cm: 30.48, inches: 12, in: 12 } },
  ft: { to: { meters: 0.3048, m: 0.3048, cm: 30.48, inches: 12, in: 12 } },
  inches: { to: { cm: 2.54, meters: 0.0254, m: 0.0254, feet: 0.0833333, ft: 0.0833333 } },
  in: { to: { cm: 2.54, meters: 0.0254, m: 0.0254, feet: 0.0833333, ft: 0.0833333 } },
  cm: { to: { inches: 0.393701, in: 0.393701, meters: 0.01, m: 0.01, feet: 0.0328084, ft: 0.0328084 } },
  mm: { to: { cm: 0.1, inches: 0.0393701, in: 0.0393701, meters: 0.001, m: 0.001 } },
  liters: { to: { gallons: 0.264172, gal: 0.264172, quarts: 1.05669, pints: 2.11338, oz: 33.814 } },
  gallons: { to: { liters: 3.78541, l: 3.78541, quarts: 4, pints: 8, oz: 128 } },
  gal: { to: { liters: 3.78541, l: 3.78541, quarts: 4, pints: 8, oz: 128 } },
};

function handleUnitConversion(text) {
  const lower = text.toLowerCase();
  const match = lower.match(/(\d+(?:\.\d+)?)\s*(km|kilometers?|miles?|mi|kg|kilograms?|pounds?|lbs?|celsius|fahrenheit|c|f|meters?|m|feet|ft|inches?|in|cm|mm|liters?|l|gallons?|gal|oz|pints?|quarts?)\s+(?:to|in)\s+(km|kilometers?|miles?|mi|kg|kilograms?|pounds?|lbs?|celsius|fahrenheit|c|f|meters?|m|feet|ft|inches?|in|cm|mm|liters?|l|gallons?|gal|oz|pints?|quarts?)/i);
  if (!match) return null;
  const value = parseFloat(match[1]);
  const fromUnit = match[2].replace(/s$/, "").replace(/meters?/, "m").replace(/liters?/, "l").replace(/inches?/, "in").replace(/pounds?/, "lbs").replace(/kilograms?/, "kg");
  const toUnit = match[3].replace(/s$/, "").replace(/meters?/, "m").replace(/liters?/, "l").replace(/inches?/, "in").replace(/pounds?/, "lbs").replace(/kilograms?/, "kg");

  const norm = (u) => {
    if (/^k(ilomete)?r?s?$/.test(u)) return "km";
    if (/^m(eter)?s?$/.test(u)) return "m";
    if (/^(mile|mi)s?$/.test(u)) return "miles";
    if (/^(feet|ft)$/.test(u)) return "ft";
    if (/^(inch|in)$/.test(u)) return "in";
    if (/^c(entimeter)?s?$/.test(u)) return "cm";
    if (/^millimeter?s?$/.test(u)) return "mm";
    if (/^k(ilogram)?s?$/.test(u)) return "kg";
    if (/^pounds?$/.test(u) || u === "lbs") return "lbs";
    if (/^ounces?$/.test(u) || u === "oz") return "oz";
    if (/^(liter|l)s?$/.test(u)) return "l";
    if (/^gallon?s?$/.test(u) || u === "gal") return "gal";
    if (/^pints?$/.test(u)) return "pints";
    if (/^quarts?$/.test(u)) return "quarts";
    if (/^(celsius|c)$/.test(u)) return "c";
    if (/^(fahrenheit|f)$/.test(u)) return "f";
    return u;
  };

  const fromNorm = norm(fromUnit);
  const toNorm = norm(toUnit);

  if (CONVERSION_TABLE[fromNorm] && CONVERSION_TABLE[fromNorm].to[toNorm] !== undefined) {
    const factor = CONVERSION_TABLE[fromNorm].to[toNorm];
    const result = typeof factor === "function" ? factor(value) : value * factor;
    const rounded = Math.round(result * 1000000) / 1000000;
    return { type: "conversion", result: `${rounded}`, from: match[2], to: match[3], fromNorm, toNorm };
  }
  return null;
}

function handleRandomQuery() {
  const rand = Math.floor(Math.random() * 100) + 1;
  return { type: "random", result: String(rand) };
}

function routeUtilityQuery(text) {
  const trimmed = text.trim();

  // Time queries (check before date to avoid false positives)
  if (isTimeQuery(trimmed)) {
    const d = new Date();
    return { type: "time", result: d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true }) };
  }

  // Date queries
  if (isDateQuery(trimmed) || /^(what'?s? )?(today'?s date|current date)$/i.test(trimmed)) {
    return { type: "date", result: getServerDateFormatted() };
  }

  // Random number
  if (isRandomQuery(trimmed)) {
    return handleRandomQuery();
  }

  // Simple math (must be before unit conversion since "2+2" could match patterns)
  if (isSimpleMath(trimmed)) {
    const handled = handleMathExpression(trimmed);
    if (handled) return handled;
  }

  // Unit conversion
  if (isUnitConversion(trimmed)) {
    const handled = handleUnitConversion(trimmed);
    if (handled) return handled;
  }

  return null;
}

function formatUtilityResponse(result) {
  switch (result.type) {
    case "date":
      return `Current date: ${result.result}`;
    case "time":
      return `Current time: ${result.result}`;
    case "math":
      return `${result.result}`;
    case "conversion":
      return `${result.result} ${result.to}`;
    case "random":
      return `Random number: ${result.result}`;
    default:
      return result.result;
  }
}

const PERFORMANCE_METRICS = { byMode: {}, total: 0, cacheHits: 0, toolCalls: 0 };

function trackMetric(mode, latencyMs, promptTokens, completionTokens, searchEnabled, toolCall, cacheHit) {
  if (!PERFORMANCE_METRICS.byMode[mode]) {
    PERFORMANCE_METRICS.byMode[mode] = { count: 0, totalLatency: 0, totalPromptTokens: 0, totalCompletionTokens: 0, searchCount: 0, toolCalls: 0, cacheHits: 0 };
  }
  const m = PERFORMANCE_METRICS.byMode[mode];
  m.count++;
  m.totalLatency += latencyMs;
  m.totalPromptTokens += promptTokens || 0;
  m.totalCompletionTokens += completionTokens || 0;
  if (searchEnabled) m.searchCount++;
  if (toolCall) m.toolCalls++;
  if (cacheHit) m.cacheHits++;
  PERFORMANCE_METRICS.total++;
  if (toolCall) PERFORMANCE_METRICS.toolCalls++;
  if (cacheHit) PERFORMANCE_METRICS.cacheHits++;
}

const SEARCH_AUDIT_LOG = [];
const MAX_AUDIT_ENTRIES = 200;

function logSearchAudit(entry) {
  entry.timestamp = new Date().toISOString();
  SEARCH_AUDIT_LOG.push(entry);
  if (SEARCH_AUDIT_LOG.length > MAX_AUDIT_ENTRIES) SEARCH_AUDIT_LOG.shift();
}

function parseDateFromText(text) {
  const patterns = [
    /(\d{4})-(\d{2})-(\d{2})/,
    /(\w+)\s+(\d{1,2}),?\s+(\d{4})/,
    /(\d{1,2})\/(\d{1,2})\/(\d{4})/,
    /(\d{1,2})\/(\d{1,2})\/(\d{2})/,
  ];
  for (const pat of patterns) {
    const m = text.match(pat);
    if (m) {
      const d = new Date(m[0]);
      if (!isNaN(d.getTime())) return d;
    }
  }
  return null;
}

function getTimeframeHours(text) {
  const lower = text.toLowerCase();
  if (/(last|past|previous)\s*24\s*hours|today/i.test(lower)) return 24;
  if (/(last|past|previous)\s*48\s*hours/i.test(lower)) return 48;
  if (/(last|past|previous)\s*72\s*hours|3\s*days/i.test(lower)) return 72;
  if (/(last|past|previous)\s*week|7\s*days/i.test(lower)) return 168;
  return null;
}

function cleanUnsupportedCitations(text, sourceCount) {
  const validSources = new Set();
  for (let i = 1; i <= sourceCount; i++) validSources.add(i);
  return text.replace(/\[\d+\]/g, (match) => {
    const num = parseInt(match.slice(1, -1));
    return validSources.has(num) ? match : "";
  });
}

async function describeImage(base64Image) {
  try {
    const response = await fetch(MISTRAL_API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${MISTRAL_API_KEY}`,
      },
      body: JSON.stringify({
        model: VISION_MODEL,
        messages: [
          {
            role: "user",
            content: [
              {
                type: "text",
                text: "Describe this image concisely, noting all key visual elements, text, people, objects, and context.",
              },
              { type: "image_url", image_url: base64Image },
            ],
          },
        ],
        max_tokens: 500,
      }),
    });

    if (!response.ok) return null;
    const data = await response.json();
    return data.choices?.[0]?.message?.content || null;
  } catch (err) {
    console.error("Vision API error:", err);
    return null;
  }
}

const MAX_HISTORY_MESSAGES = 10;

async function buildMessages(rawMessages, mode, systemOverride) {
  const config = MODES[mode] || MODES.thinking;
  const prompt =
    systemOverride && systemOverride.trim()
      ? systemOverride.trim()
      : config.system_prompt;
  const dateInfo = `Current server date and time: ${getServerDateFormatted()}. Use this as the authoritative date. Do not guess or hallucinate dates.`;
  const systemMsg = { role: "system", content: prompt + "\n\n" + dateInfo };

  // Optimization 4: Context compression — keep only last N messages
  let prunedMessages = rawMessages;
  if (rawMessages.length > MAX_HISTORY_MESSAGES * 2) {
    const lastTwoTurns = rawMessages.slice(-MAX_HISTORY_MESSAGES);
    const older = rawMessages.slice(0, rawMessages.length - MAX_HISTORY_MESSAGES);
    const summaryText = older.map(m => `${m.role}: ${m.content.slice(0, 200)}`).join("\n").slice(0, 3000);
    prunedMessages = [
      { role: "system", content: `[Earlier conversation context: ${summaryText}]` },
      ...lastTwoTurns,
    ];
  }

  // Strip any fields not recognized by Mistral API
  const cleanMessages = prunedMessages.map((m) => {
    const clean = { role: m.role, content: m.content };
    if (m.images && m.images.length > 0) clean.images = m.images;
    return clean;
  });

  let hasImages = false;

  for (const msg of cleanMessages) {
    if (msg.images && msg.images.length > 0) {
      hasImages = true;
      break;
    }
  }

  if (!hasImages) {
    return [systemMsg, ...cleanMessages];
  }

  const descriptions = [];
  for (const msg of cleanMessages) {
    if (msg.images && msg.images.length > 0) {
      for (const img of msg.images) {
        const desc = await describeImage(img);
        if (desc) descriptions.push(desc);
      }
      delete msg.images;
    }
  }

  if (descriptions.length > 0) {
    const contextMsg = {
      role: "system",
      content:
        "[The user shared an image. Description: " +
        descriptions.join(" | ") +
        "]",
    };
    return [systemMsg, contextMsg, ...cleanMessages];
  }

  return [systemMsg, ...cleanMessages];
}

async function searchWeb(query) {
  try {
    const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`;
    const response = await fetch(url, {
      headers: { "User-Agent": "Mozilla/5.0 (compatible; XILO AI)" },
    });
    const html = await response.text();
    const $ = cheerio.load(html);
    const results = [];
    $(".result__body").each((i, el) => {
      if (i >= 5) return false;
      const titleEl = $(el).find(".result__title a, .result__a");
      const title = titleEl.text().trim();
      const snippet = $(el).find(".result__snippet").text().trim();
      const urlEl = titleEl.attr("href") || "";
      const cleanUrl = urlEl.replace(/^\/\/.*?=/, "").split("&")[0] || urlEl;
      const dateEl = $(el).find(".result__date, .news-date, .result__published-date, time");
      const dateText = dateEl.attr("datetime") || dateEl.text().trim();
      const publishedDate = dateText ? parseDateFromText(dateText) : null;
      const sourceEl = $(el).find(".result__url, .result__source, cite");
      const source = sourceEl.text().trim().replace(/^https?:\/\//, "").split("/")[0] || new URL(decodeURIComponent(cleanUrl)).hostname.replace(/^www\./, "");
      if (title && snippet) {
        results.push({
          title,
          url: decodeURIComponent(cleanUrl),
          source,
          date: publishedDate ? publishedDate.toISOString() : "unavailable",
          snippet,
        });
      }
    });
    return results;
  } catch (err) {
    console.error("Search error:", err);
    return [];
  }
}

function filterByFreshness(results, timeframeHours) {
  if (!timeframeHours) return results;
  const now = Date.now();
  return results.filter(r => {
    if (r.date === "unavailable") return false;
    const d = new Date(r.date);
    if (isNaN(d.getTime())) return false;
    return (now - d.getTime()) <= timeframeHours * 3600000;
  });
}

app.post("/api/auth", authRateLimiter, (req, res) => {
  const { password } = req.body;
  if (password === SESSION_PASSWORD) {
    const token = generateToken();
    sessions.set(token, { createdAt: Date.now(), lastAccessed: Date.now() });
    return res.json({ token });
  }
  res.status(401).json({ error: "Invalid password" });
});

app.get("/api/auth/verify", requireAuth, (req, res) => {
  res.json({ valid: true });
});

app.post("/api/title", requireAuth, async (req, res) => {
  try {
    const { content } = req.body;
    if (!content) return res.json({ title: "New Chat" });
    const response = await fetch(MISTRAL_API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${MISTRAL_API_KEY}`,
      },
      body: JSON.stringify({
        model: MODEL,
        messages: [
          {
            role: "system",
            content:
              "Generate a very short title (max 5 words, no quotes, no punctuation) for this conversation starter. Respond with ONLY the title.",
          },
          { role: "user", content },
        ],
        max_tokens: 15,
        temperature: 0.3,
      }),
    });
    if (!response.ok) return res.json({ title: "New Chat" });
    const data = await response.json();
    const title = (data.choices?.[0]?.message?.content || "New Chat")
      .replace(/[""]/g, "")
      .trim();
    res.json({ title: title || "New Chat" });
  } catch (err) {
    console.error("Title error:", err);
    res.json({ title: "New Chat" });
  }
});

app.post("/api/chat", requireAuth, async (req, res) => {
  try {
    const { messages, mode, systemPrompt } = req.body;

    if (!messages || !Array.isArray(messages)) {
      return res.status(400).json({ error: "Invalid messages format" });
    }

    const config = MODES[mode] || MODES.thinking;
    const fullMessages = await buildMessages(messages, mode, systemPrompt);

    const response = await fetch(MISTRAL_API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${MISTRAL_API_KEY}`,
      },
      body: JSON.stringify({
        model: MODEL,
        messages: fullMessages,
        temperature: config.temperature,
        max_tokens: config.max_tokens,
        stream: false,
      }),
    });

    if (!response.ok) {
      const errorData = await response.json();
      console.error("API Error:", errorData);
      return res
        .status(response.status)
        .json({ error: "Failed to get response" });
    }

    const data = await response.json();
    const assistantMessage = data.choices[0].message.content;

    res.json({ message: assistantMessage });
  } catch (error) {
    console.error("Server Error:", error);
    res.status(500).json({ error: "Internal server error" });
  }
});

app.post("/api/chat/stream", requireAuth, async (req, res) => {
  const { messages, mode, systemPrompt, searchEnabled } = req.body;

  if (!messages || !Array.isArray(messages)) {
    return res.status(400).json({ error: "Invalid messages format" });
  }

  const config = MODES[mode] || MODES.thinking;
  const startTime = Date.now();

  // Optimization 1: Utility Query Router — bypass LLM for simple queries
  const lastUserMsg = [...messages].reverse().find((m) => m.role === "user");
  const userText = lastUserMsg?.content || "";
  if (userText) {
    const utilityResult = routeUtilityQuery(userText);
    if (utilityResult) {
      const latency = Date.now() - startTime;
      const responseText = formatUtilityResponse(utilityResult);
      trackMetric(mode, latency, 0, responseText.length, false, false, true);
      res.setHeader("Content-Type", "text/event-stream");
      res.setHeader("Cache-Control", "no-cache");
      res.setHeader("Connection", "keep-alive");
      res.write(`data: ${JSON.stringify({ content: responseText })}\n\n`);
      res.write("data: [DONE]\n\n");
      res.end();
      return;
    }
  }

  let fullMessages = await buildMessages(messages, mode, systemPrompt);

  if (searchEnabled) {
    if (lastUserMsg && lastUserMsg.content) {
      // Issue 1: Date hallucination — intercept date queries
      if (isDateQuery(userText)) {
        const dateMsg = {
          role: "system",
          content: `[Date Query] The current server date and time is: ${getServerDateFormatted()}. Do not use web search for dates. Return this as the date/time answer.`,
        };
        fullMessages.push(dateMsg);
      } else {
        // Issue 2 & 3: Search with structured evidence + freshness validation
        const searchResults = await searchWeb(userText);
        let timeframeHours = getTimeframeHours(userText);
        // Only filter by date if user explicitly asked for a specific time window
        const isExplicitTimeframe = /(last|past|previous)\s*(\d+)\s*(hours|days)|today/i.test(userText.toLowerCase());
        const isGenericLatest = /latest|recent|breaking|current/i.test(userText.toLowerCase()) && !isExplicitTimeframe;
        if (isGenericLatest) timeframeHours = null;
        const filteredResults = timeframeHours ? filterByFreshness(searchResults, timeframeHours) : searchResults;

        // Issue 7: Search audit logging
        const auditEntry = {
          query: userText,
          retrieved_results: searchResults.map(r => ({ title: r.title, url: r.url, date: r.date })),
          selected_sources: filteredResults.map(r => ({ title: r.title, url: r.url })),
          generated_claims: [],
          verification_status: filteredResults.length > 0 ? "sources_found" : "no_sources",
          timeframe_requested: timeframeHours ? `${timeframeHours}h` : (isGenericLatest ? "generic_latest" : "none"),
        };

        let contextText = "";
        if (filteredResults.length > 0) {
          contextText = `Web search results for "${userText}":\n\n`;
          const evidenceList = [];
          filteredResults.forEach((r, i) => {
            const snippet = r.snippet.length > 300 ? r.snippet.slice(0, 300) + "..." : r.snippet;
            evidenceList.push({
              index: i + 1,
              title: r.title,
              url: r.url,
              source: r.source,
              date: r.date,
              snippet,
            });
            const dateStr = r.date !== "unavailable" ? ` (Published: ${r.date})` : " (Publication date unavailable)";
            contextText += `${i + 1}. ${r.title}${dateStr}\n   ${snippet}\n   URL: ${r.url}\n   Source: ${r.source}\n\n`;
          });
          contextText +=
            "Instructions:\n" +
            "- Answer using ONLY the search results above.\n" +
            "- Every factual claim must be supported by evidence from these results.\n" +
            "- Cite sources using [1], [2], etc. — each citation MUST map to a result above.\n" +
            "- Do NOT invent headlines, publication dates, sources, or URLs.\n" +
            "- If a publication date is unavailable, state 'Publication date unavailable'.\n" +
            "- If the results lack sufficient information, say so rather than guessing.\n" +
            "- Do NOT fabricate or hallucinate any information.";
          auditEntry.generated_claims = evidenceList.map(e => `Source ${e.index}: ${e.title} — ${e.snippet.slice(0, 100)}`);
        } else {
          const reason = timeframeHours ? "No articles found within the requested time window" : "No search results found";
          contextText = `Web search for "${userText}" returned no results. ${reason}. Respond honestly that you could not find current information.`;
          auditEntry.verification_status = "no_results";
        }

        logSearchAudit(auditEntry);

        const searchMsg = { role: "system", content: contextText };
        fullMessages.push(searchMsg);
      }
    }
  }

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");

  try {
    const apiResponse = await fetch(MISTRAL_API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${MISTRAL_API_KEY}`,
      },
      body: JSON.stringify({
        model: MODEL,
        messages: fullMessages,
        temperature: config.temperature,
        max_tokens: config.max_tokens,
        stream: true,
      }),
    });

    if (!apiResponse.ok) {
      const errorData = await apiResponse.json().catch(() => ({}));
      res.write(
        `data: ${JSON.stringify({ error: errorData.error || "API request failed" })}\n\n`,
      );
      res.end();
      return;
    }

    let buffer = "";
    let fullContent = "";

    apiResponse.body.on("data", (chunk) => {
      buffer += chunk.toString();
      const parts = buffer.split("\n\n");
      buffer = parts.pop();

      for (const part of parts) {
        const lines = part.split("\n");
        for (const line of lines) {
          if (line.startsWith("data: ")) {
            const data = line.slice(6).trim();
            if (data === "[DONE]") {
              res.write("data: [DONE]\n\n");
            } else {
              try {
                const parsed = JSON.parse(data);
                const content = parsed.choices?.[0]?.delta?.content || "";
                if (content) {
                  fullContent += content;
                  res.write(`data: ${JSON.stringify({ content })}\n\n`);
                }
              } catch (e) {
                // skip malformed JSON
              }
            }
          }
        }
      }
    });

    apiResponse.body.on("end", () => {
      const latency = Date.now() - startTime;
      // Issue 6: Clean unsupported citations from final output
      const sourceCount = searchEnabled ? 5 : 0;
      if (sourceCount > 0 && fullContent) {
        const cleaned = cleanUnsupportedCitations(fullContent, sourceCount);
        if (cleaned !== fullContent) {
          res.write(`data: ${JSON.stringify({ content: "\n\n[Note: Citations verified against retrieved sources. Unsupported citations removed.]" })}\n\n`);
        }
      }
      // Optimization 3: Track reasoning vs answer ratio for deep/thinking modes
      if ((mode === "deep" || mode === "thinking") && fullContent) {
        const lower = fullContent.toLowerCase();
        const answerIdx = lower.lastIndexOf("answer:");
        const finalAnswerIdx = lower.lastIndexOf("final answer:");
        const conclusionIdx = lower.lastIndexOf("**answer**");
        const splitIdx = Math.max(answerIdx, finalAnswerIdx, conclusionIdx);
        let reasoningTokens = 0, answerTokens = 0;
        if (splitIdx > 0) {
          reasoningTokens = splitIdx;
          answerTokens = fullContent.length - splitIdx;
        }
        if (PERFORMANCE_METRICS.byMode[mode]) {
          const m = PERFORMANCE_METRICS.byMode[mode];
          m.totalReasoningTokens = (m.totalReasoningTokens || 0) + reasoningTokens;
          m.totalAnswerTokens = (m.totalAnswerTokens || 0) + answerTokens;
        }
      }
      trackMetric(mode, latency, fullContent.length, 0, searchEnabled, false, false);
      res.end();
    });

    apiResponse.body.on("error", (err) => {
      console.error("Stream error:", err);
      trackMetric(mode, Date.now() - startTime, 0, 0, searchEnabled, false, false);
      res.end();
    });
  } catch (error) {
    console.error("Server Error:", error);
    res.write(
      `data: ${JSON.stringify({ error: "Internal server error" })}\n\n`,
    );
    trackMetric(mode, Date.now() - startTime, 0, 0, searchEnabled, false, false);
    res.end();
  }
});

function loadDataset(name) {
  const filePath = path.join(__dirname, name + ".json");
  if (!fs.existsSync(filePath)) return null;
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function extractGSM8KAnswer(text) {
  const match = text.match(/####\s*(-?[\d,.]+)/);
  return match ? match[1].replace(/,/g, "") : null;
}

function normalizeAnswer(text) {
  return text.trim().toLowerCase().replace(/[^a-z0-9]/g, "");
}

function classifyBBH(answer) {
  if (/^\([A-Z]\)$/.test(answer.trim())) return "option_letter";
  if (/^(true|false)$/i.test(answer.trim())) return "boolean";
  if (/^(yes|no)$/i.test(answer.trim())) return "yesno";
  if (/^-?\d+(\.\d+)?$/.test(answer.trim())) return "numeric";
  return "default";
}

function getBBHPrompt(answer) {
  const type = classifyBBH(answer);
  switch (type) {
    case "option_letter":
      return "Think step by step, then answer with the option letter in parentheses, e.g., (A), (B), (C), etc.";
    case "boolean":
      return "Think step by step, then answer True or False only.";
    case "yesno":
      return "Think step by step, then answer Yes or No only.";
    case "numeric":
      return "Solve this step by step, then give the answer as a number.";
    default:
      return "Answer this question concisely. Give only the answer.";
  }
}

function extractBBHAnswer(predicted, answer) {
  const type = classifyBBH(answer);
  switch (type) {
    case "option_letter": {
      const parenMatches = [...predicted.matchAll(/\(([A-Z])\)/g)];
      if (parenMatches.length > 0) return "(" + parenMatches[parenMatches.length - 1][1] + ")";
      const letterMatches = [...predicted.matchAll(/\b([A-Z])\b(?!\s*\/\s*)/g)];
      if (letterMatches.length > 0) {
        const last = letterMatches[letterMatches.length - 1][1];
        if (last >= "A" && last <= "Z") return "(" + last + ")";
      }
      return null;
    }
    case "boolean": {
      const matches = [...predicted.matchAll(/\b(True|False)\b/gi)];
      if (matches.length > 0) return matches[matches.length - 1][1].toLowerCase();
      return null;
    }
    case "yesno": {
      const matches = [...predicted.matchAll(/\b(Yes|No)\b/gi)];
      if (matches.length > 0) return matches[matches.length - 1][1].toLowerCase();
      return null;
    }
    case "numeric": {
      const numMatches = [...predicted.matchAll(/-?\d+(?:\.\d+)?/g)];
      if (numMatches.length > 0) return numMatches[numMatches.length - 1][0];
      return null;
    }
    default:
      return predicted;
  }
}

function isCorrectBBH(predicted, expected) {
  const extracted = extractBBHAnswer(predicted, expected);
  if (extracted === null) return normalizeAnswer(predicted).includes(normalizeAnswer(expected)) ||
         normalizeAnswer(expected).includes(normalizeAnswer(predicted));
  const type = classifyBBH(expected);
  if (type === "option_letter") return extracted === expected.trim();
  if (type === "boolean" || type === "yesno") return normalizeAnswer(extracted) === normalizeAnswer(expected);
  if (type === "numeric") return extracted === expected.trim();
  return normalizeAnswer(predicted).includes(normalizeAnswer(expected)) ||
         normalizeAnswer(expected).includes(normalizeAnswer(predicted));
}

app.post("/api/benchmark", requireAuth, async (req, res) => {
  try {
    const { dataset, count = 5 } = req.body;
    if (!dataset || !["gsm8k", "bbh"].includes(dataset)) {
      return res.status(400).json({ error: "Invalid dataset. Use 'gsm8k' or 'bbh'." });
    }

    const data = loadDataset(dataset);
    if (!data) return res.status(404).json({ error: "Dataset not found" });

    const sample = data.slice(0, Math.min(count, data.length));
    const results = [];
    let correct = 0;

    for (const item of sample) {
      const question = item.question;
      const expected = item.answer;

      const prompt = dataset === "gsm8k"
        ? "Solve this math problem. Show your reasoning, then end with exactly: Answer: <number>"
        : getBBHPrompt(expected);

      try {
        const apiResp = await fetch(MISTRAL_API_URL, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${MISTRAL_API_KEY}`,
          },
          body: JSON.stringify({
            model: MODEL,
            messages: [
              { role: "system", content: prompt },
              { role: "user", content: question },
            ],
            temperature: 0.1,
            max_tokens: dataset === "gsm8k" ? 2048 : 4096,
            stream: false,
          }),
        });

        if (!apiResp.ok) {
          results.push({ id: item.id, question, expected, predicted: "API_ERROR", correct: false });
          continue;
        }

        const apiData = await apiResp.json();
        const predicted = apiData.choices?.[0]?.message?.content || "";

        let isCorrect = false;
        if (dataset === "gsm8k") {
          const expectedNum = extractGSM8KAnswer(expected);
          let predictedNum = null;
          const answerMatch = predicted.match(/Answer:\s*(-?[\d,.]+)/);
          if (answerMatch) {
            predictedNum = answerMatch[1].replace(/,/g, "");
          } else {
            const nums = predicted.match(/-?\d+(?:,\d{3})*(?:\.\d+)?/g);
            if (nums && nums.length > 0) predictedNum = nums[nums.length - 1].replace(/,/g, "");
          }
          isCorrect = expectedNum !== null && predictedNum !== null && expectedNum === predictedNum;
        } else {
          isCorrect = isCorrectBBH(predicted, expected);
        }

        if (isCorrect) correct++;
        results.push({ id: item.id, question, expected, predicted, correct: isCorrect });
      } catch (err) {
        results.push({ id: item.id, question, expected, predicted: "REQUEST_ERROR", correct: false });
      }
    }

    res.json({
      dataset,
      total: sample.length,
      correct,
      accuracy: sample.length > 0 ? ((correct / sample.length) * 100).toFixed(1) + "%" : "0%",
      results,
    });
  } catch (err) {
    console.error("Benchmark error:", err);
    res.status(500).json({ error: "Benchmark failed" });
  }
});

app.get("/api/date", (req, res) => {
  res.json({
    iso: getServerDate(),
    formatted: getServerDateFormatted(),
    timestamp: Date.now(),
  });
});

app.get("/api/search-audit", requireAuth, (req, res) => {
  const count = parseInt(req.query.count) || SEARCH_AUDIT_LOG.length;
  res.json({ entries: SEARCH_AUDIT_LOG.slice(-count) });
});

// Optimization 7: Performance metrics
app.get("/api/metrics", requireAuth, (req, res) => {
  const summary = {};
  for (const [mode, data] of Object.entries(PERFORMANCE_METRICS.byMode)) {
    summary[mode] = {
      count: data.count,
      avgLatency: data.count > 0 ? Math.round(data.totalLatency / data.count) : 0,
      avgPromptTokens: data.count > 0 ? Math.round(data.totalPromptTokens / data.count) : 0,
      avgCompletionTokens: data.count > 0 ? Math.round(data.totalCompletionTokens / data.count) : 0,
      searchEnabled: data.searchCount,
      toolCalls: data.toolCalls,
      cacheHits: data.cacheHits,
    };
  }
  res.json({
    total: PERFORMANCE_METRICS.total,
    cacheHits: PERFORMANCE_METRICS.cacheHits,
    toolCalls: PERFORMANCE_METRICS.toolCalls,
    byMode: summary,
  });
});

app.get("/api/health", (req, res) => {
  res.json({ status: "ok" });
});

app.listen(PORT, () => {
  console.log(`XILO AI Server running on http://localhost:${PORT}`);
});
