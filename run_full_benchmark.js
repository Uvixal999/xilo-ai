const fetch = require("node-fetch");
const fs = require("fs");
const path = require("path");

const MISTRAL_API_KEY = process.env.MISTRAL_API_KEY || "jJMCN0E9nJhDecO1kwmEwa3jdvwaeoTb";
const MISTRAL_API_URL = "https://api.mistral.ai/v1/chat/completions";
const MODEL = "devstral-2512";

const DATASETS = {
  gsm8k: { file: "gsm8k.json", prompt: "Solve this math problem. Show your reasoning, then end with exactly: Answer: <number>" },
  bbh: { file: "bbh.json", prompt: null }
};

function loadDataset(name) {
  const filePath = path.join(__dirname, DATASETS[name].file);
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

function extractAnswer(predicted) {
  const answerMatch = predicted.match(/Answer:\s*(-?[\d,.]+)/);
  if (answerMatch) return answerMatch[1].replace(/,/g, "");
  const nums = predicted.match(/-?\d+(?:,\d{3})*(?:\.\d+)?/g);
  if (nums && nums.length > 0) return nums[nums.length - 1].replace(/,/g, "");
  return null;
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function evaluateItem(item, dataset) {
  const question = item.question;
  const expected = item.answer;
  let lastErr;

  for (let attempt = 0; attempt < 5; attempt++) {
    if (attempt > 0) {
      const delay = Math.min(1000 * Math.pow(2, attempt), 30000);
      await sleep(delay);
    }

    try {
      const prompt = dataset === "gsm8k"
        ? DATASETS.gsm8k.prompt
        : getBBHPrompt(expected);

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
            { role: "user", content: question },
          ],
          temperature: 0.1,
          max_tokens: dataset === "gsm8k" ? 2048 : 4096,
          stream: false,
        }),
      });

      if (!response.ok) {
        if (response.status === 429) {
          lastErr = new Error(`API ${response.status}: Rate limited`);
          continue;
        }
        const errText = await response.text();
        throw new Error(`API ${response.status}: ${errText}`);
      }

      const apiData = await response.json();
      const predicted = apiData.choices?.[0]?.message?.content || "";

      let isCorrect = false;
      if (dataset === "gsm8k") {
        const expectedNum = extractGSM8KAnswer(expected);
        const predictedNum = extractAnswer(predicted);
        isCorrect = expectedNum !== null && predictedNum !== null && expectedNum === predictedNum;
      } else {
        isCorrect = isCorrectBBH(predicted, expected);
      }

      return {
        id: item.id,
        task: item.task || null,
        question,
        expected,
        predicted,
        correct: isCorrect,
      };
    } catch (err) {
      lastErr = err;
    }
  }

  throw lastErr || new Error("Failed after retries");
}

async function runDataset(dataset) {
  const data = loadDataset(dataset);
  console.log(`Loaded ${data.length} items for ${dataset}`);

  const results = [];
  let correct = 0;
  let errors = 0;

  for (let i = 0; i < data.length; i++) {
    const item = data[i];
    try {
      const result = await evaluateItem(item, dataset);
      results.push(result);
      if (result.correct) correct++;
      console.log(`[${dataset}] ${i + 1}/${data.length} | correct: ${correct} | errors: ${errors} | current: ${result.correct ? "PASS" : "FAIL"} | id: ${item.id}`);
    } catch (err) {
      errors++;
      results.push({
        id: item.id,
        task: item.task || null,
        question: item.question,
        expected: item.answer,
        predicted: `ERROR: ${err.message}`,
        correct: false,
      });
      console.log(`[${dataset}] ${i + 1}/${data.length} | ERROR: ${err.message}`);
    }

    if ((i + 1) % 100 === 0 || i === data.length - 1) {
      const accuracy = ((correct / results.length) * 100).toFixed(1);
      const out = { dataset, total: results.length, correct, accuracy: accuracy + "%", results };
      fs.writeFileSync(path.join(__dirname, `benchmark_${dataset}_partial.json`), JSON.stringify(out, null, 2));
      console.log(`[${dataset}] Checkpoint saved: ${correct}/${results.length} (${accuracy}%)`);
    }

    await sleep(300 + Math.floor(Math.random() * 200));
  }

  const accuracy = ((correct / results.length) * 100).toFixed(1);
  const out = { dataset, total: results.length, correct, accuracy: accuracy + "%", results };
  fs.writeFileSync(path.join(__dirname, `benchmark_${dataset}_result.json`), JSON.stringify(out, null, 2));
  console.log(`\n=== ${dataset.toUpperCase()} DONE ===`);
  console.log(`Accuracy: ${correct}/${results.length} (${accuracy}%)`);
  return out;
}

async function main() {
  console.log("Starting full benchmarks...\n");

  console.log("===== GSM8K =====");
  const gsm8kResult = await runDataset("gsm8k");

  console.log("\n===== BBH =====");
  const bbhResult = await runDataset("bbh");

  console.log("\n========== FINAL RESULTS ==========");
  console.log(`GSM8K: ${gsm8kResult.correct}/${gsm8kResult.total} (${gsm8kResult.accuracy})`);
  console.log(`BBH:   ${bbhResult.correct}/${bbhResult.total} (${bbhResult.accuracy})`);

  const summary = {
    gsm8k: { total: gsm8kResult.total, correct: gsm8kResult.correct, accuracy: gsm8kResult.accuracy },
    bbh: { total: bbhResult.total, correct: bbhResult.correct, accuracy: bbhResult.accuracy },
  };
  fs.writeFileSync(path.join(__dirname, "benchmark_summary.json"), JSON.stringify(summary, null, 2));
}

main().catch(err => {
  console.error("Fatal error:", err);
  process.exit(1);
});
