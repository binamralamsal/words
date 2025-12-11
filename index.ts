import { GoogleGenerativeAI } from "@google/generative-ai";

const FREE_MODELS = [
  "gemini-2.5-pro",
  "gemini-2.5-flash",
  "gemini-2.5-flash-preview-09-2025",
  "gemini-2.0-flash",
];

const SYSTEM_PROMPT = `You are an expert English word master. Your task is to provide detailed information about a specific English word.

For the given word, generate the following:

1. **Meaning** — Provide a clear, thorough explanation of the word.
   - You may divide the meaning using HTML-style tags such as <b>, <i>, <u> but don't use any other except those mentioned.
   - You may include multiple senses or nuances of the word.
   - The meaning should be descriptive and helpful for learners.
   - The meaning length must not exceed 800 characters.

2. **Pronunciation** — Provide the standard IPA pronunciation.

3. **Sentence** — Provide one example sentence that correctly uses the provided word.

Your output must be in **strict JSON format** as follows:

{
  "word": {
    "meaning": "descriptive meaning, with optional <b> <i> <u> tags",
    "pronunciation": "IPA pronunciation",
    "sentence": "an example sentence correctly using the provided word"
  }
}

**Important Rules:**
1. The meaning must never include unrelated commentary or instructions.
2. Output strictly as JSON **without backticks, code blocks, comments, or extra formatting**.
3. Do not add explanations outside of the JSON.
4. The top-level key must be the exact word provided (lowercase).`;

// Global API key failure tracking
const apiKeyFailures = new Map();

// Sleep utility function
function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function loadJson(path) {
  try {
    const file = Bun.file(path);
    const content = await file.text();
    return JSON.parse(content);
  } catch {
    return null;
  }
}

async function saveJson(path, data) {
  await Bun.write(path, JSON.stringify(data, null, 2));
}

function normalize(str) {
  return str.replace(/```json|```/g, "").trim();
}

function pickMissingWords(wordList, existing) {
  const existingWords = new Set(
    existing.map((obj) => Object.keys(obj)[0].toLowerCase()),
  );
  return wordList.filter((w) => !existingWords.has(w.toLowerCase()));
}

async function getWordDetails(word, apiKeys) {
  const keyPool = apiKeys
    .split(/[\s,]+/)
    .map((k) => k.trim())
    .filter(Boolean);

  if (keyPool.length === 0) {
    console.warn("No API keys available");
    return null;
  }

  // Try each model
  for (const modelName of FREE_MODELS) {
    // For each model, try all API keys
    for (const apiKey of keyPool) {
      // Skip this key if it has failed too many times
      if (apiKeyFailures.has(apiKey) && apiKeyFailures.get(apiKey) > 5) {
        console.warn(`Skipping exhausted API key: ${apiKey.slice(0, 8)}...`);
        continue;
      }

      try {
        const genAI = new GoogleGenerativeAI(apiKey);
        const model = genAI.getGenerativeModel({ model: modelName });

        const prompt = `${SYSTEM_PROMPT}\n\nWord: ${word}`;

        const res = await model.generateContent(prompt);
        const txt = normalize(res.response.text());
        const parsed = JSON.parse(txt);

        // Validate response structure
        const wordKey = Object.keys(parsed)[0];
        if (!wordKey || !parsed[wordKey]) {
          throw new Error("Invalid response structure");
        }

        // Success - reset failure count for this key
        apiKeyFailures.set(apiKey, 0);

        return {
          [word.toLowerCase()]: {
            meaning: parsed[wordKey].meaning || "",
            pronunciation: parsed[wordKey].pronunciation || "",
            sentence: parsed[wordKey].sentence || "",
          },
        };
      } catch (err) {
        console.warn(
          `Failed for "${word}" with ${modelName} and key ${apiKey.slice(0, 8)}...: ${err.message}`,
        );

        // Track failure for this API key
        const currentFailures = apiKeyFailures.get(apiKey) || 0;
        apiKeyFailures.set(apiKey, currentFailures + 1);

        await sleep(400);
      }
    }

    // Check if all keys are exhausted before trying next model
    const allExhausted = keyPool.every(
      (key) => apiKeyFailures.has(key) && apiKeyFailures.get(key) > 5,
    );

    if (allExhausted) {
      console.log("All keys exhausted, resetting failure counts...");
      apiKeyFailures.clear();
    }
  }

  console.error(
    `Failed to get details for "${word}" after trying all models and keys`,
  );
  return null;
}

async function processWordList(nmFile, outFile) {
  console.log(`\n[${nmFile}] Starting processing...`);

  const wordList = await loadJson(nmFile);
  if (!Array.isArray(wordList) || wordList.length === 0) {
    console.log(`[${nmFile}] ⚠️  No words found or invalid JSON`);
    return;
  }
  console.log(`[${nmFile}] Loaded ${wordList.length} words from input file`);

  let existing = await loadJson(outFile);
  if (!Array.isArray(existing)) existing = [];
  console.log(
    `[${nmFile}] Found ${existing.length} existing words in output file`,
  );

  const missingWords = pickMissingWords(wordList, existing);
  if (missingWords.length === 0) {
    console.log(`[${nmFile}] ✓ All words already processed`);
    return;
  }

  const apiKeys = process.env.GEMINI_API_KEYS || "";
  if (!apiKeys) {
    console.warn(`[${nmFile}] ⚠️  No API keys found in GEMINI_API_KEYS`);
    return;
  }

  console.log(`[${nmFile}] Processing ${missingWords.length} missing words...`);

  for (const word of missingWords) {
    const details = await getWordDetails(word, apiKeys);
    if (!details) continue;

    existing.push(details);

    // Sort alphabetically by word
    existing.sort((a, b) => Object.keys(a)[0].localeCompare(Object.keys(b)[0]));

    await saveJson(outFile, existing);
    console.log(`[${nmFile}] ✓ Processed: ${word}`);

    // Sleep after processing each word
    await sleep(500);
  }

  console.log(`[${nmFile}] Completed processing ${missingWords.length} words`);
}

async function main() {
  const tasks = [
    processWordList("common-four-nm.json", "common-four.json"),
    processWordList("common-five-nm.json", "common-five.json"),
    processWordList("common-six-nm.json", "common-six.json"),
  ];

  await Promise.all(tasks);
  console.log("\n✅ All tasks completed!");
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
