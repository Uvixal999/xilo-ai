const fetch = require("node-fetch");
const fs = require("fs");
const path = require("path");

const MISTRAL_API_KEY = process.env.MISTRAL_API_KEY || "jJMCN0E9nJhDecO1kwmEwa3jdvwaeoTb";
const MISTRAL_API_URL = "https://api.mistral.ai/v1/chat/completions";
const MODEL = "devstral-2512";

function loadDataset(name) {
  return JSON.parse(fs.readFileSync(path.join(__dirname, name + ".json"), "utf8"));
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

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function evaluateItem(item) {
  const lastErr = null;

  for (let attempt = 0; attempt < 10; attempt++) {
    if (attempt > 0) {
      const delay = Math.min(2000 * Math.pow(2, attempt - 1), 60000) + Math.floor(Math.random() * 1000);
      console.log(`  Retry ${attempt} after ${delay}ms...`);
      await sleep(delay);
    }

    try {
      const prompt = item.task ? getBBHPrompt(item.answer) : "Think step by step, then answer with the option letter in parentheses, e.g., (A), (B), (C), etc.";

      const response = await fetch(MISTRAL_API_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${MISTRAL_API_KEY}`,
        },
        body: JSON.stringify({
          model: MODEL,
          messages: [
            { role: "system", content: prompt },
            { role: "user", content: item.question },
          ],
          temperature: 0.1,
          max_tokens: 4096,
          stream: false,
        }),
      });

      if (response.status === 429) {
        console.log(`  Rate limited (attempt ${attempt + 1})`);
        continue;
      }

      if (!response.ok) {
        const errText = await response.text();
        throw new Error(`API ${response.status}: ${errText}`);
      }

      const apiData = await response.json();
      const predicted = apiData.choices?.[0]?.message?.content || "";
      const correct = isCorrectBBH(predicted, item.answer);

      return { id: item.id, question: item.question, expected: item.answer, predicted, correct };
    } catch (err) {
      if (attempt === 9) throw err;
    }
  }
}

async function main() {
  const data = loadDataset("bbh");
  console.log(`Loaded ${data.length} items for BBH`);

  const results = [];
  let correct = 0;
  let errors = 0;

  for (let i = 0; i < data.length; i++) {
    const item = data[i];
    try {
      const result = await evaluateItem(item);
      results.push(result);
      if (result.correct) correct++;
      console.log(`[bbh] ${i + 1}/${data.length} | correct: ${correct} | errors: ${errors} | ${result.correct ? "PASS" : "FAIL"} | id: ${item.id}`);
    } catch (err) {
      errors++;
      results.push({
        id: item.id,
        question: item.question,
        expected: item.answer,
        predicted: `ERROR: ${err.message}`,
        correct: false,
      });
      console.log(`[bbh] ${i + 1}/${data.length} | ERROR: ${err.message}`);
    }

    if ((i + 1) % 100 === 0 || i === data.length - 1) {
      const accuracy = ((correct / results.length) * 100).toFixed(1);
      const out = { dataset: "bbh", total: results.length, correct, accuracy: accuracy + "%", results };
      fs.writeFileSync(path.join(__dirname, "benchmark_bbh_partial.json"), JSON.stringify(out, null, 2));
      console.log(`[bbh] Checkpoint: ${correct}/${results.length} (${accuracy}%)`);
    }

    await sleep(500 + Math.floor(Math.random() * 500));
  }

  const accuracy = ((correct / results.length) * 100).toFixed(1);
  const out = { dataset: "bbh", total: results.length, correct, accuracy: accuracy + "%", results };
  fs.writeFileSync(path.join(__dirname, "benchmark_bbh_result.json"), JSON.stringify(out, null, 2));
  console.log(`\n=== BBH DONE ===`);
  console.log(`Accuracy: ${correct}/${results.length} (${accuracy}%)`);
}

main().catch(err => { console.error("Fatal:", err); process.exit(1); });
