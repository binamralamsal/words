import { OpenRouter } from "@openrouter/sdk";

const SYSTEM_PROMPT = `You are an expert English word master. Your task is to provide detailed information about multiple English words.

For each given word, generate the following:

1. **Meaning** — Provide a clear, thorough explanation of the word.
   - You may divide the meaning using HTML-style tags such as <b>, <i>, <u> but don't use any other except those mentioned.
   - You may include multiple senses or nuances of the word.
   - The meaning should be descriptive and helpful for learners.
   - The meaning length must be 650 to 800 characters.

2. **Pronunciation** — Provide the standard IPA pronunciation.

3. **Sentence** — Provide one example sentence that correctly uses the provided word.

Your output must be in **strict JSON format** as follows:

{
  "word1": {
    "meaning": "descriptive meaning, with optional <b> <i> <u> tags",
    "pronunciation": "IPA pronunciation",
    "sentence": "an example sentence correctly using the word"
  },
  "word2": {
    "meaning": "descriptive meaning, with optional <b> <i> <u> tags",
    "pronunciation": "IPA pronunciation",
    "sentence": "an example sentence correctly using the word"
  }
}

**Important Rules:**
1. The meaning must never include unrelated commentary or instructions.
2. Output strictly as JSON **without backticks, code blocks, comments, or extra formatting**.
3. Do not add explanations outside of the JSON.
4. Each word key must be the exact word provided (lowercase).
5. Meanings MUST BE 650 to 800 characters long.`;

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
  const existingWords = new Set(existing);
  return wordList.filter((w) => !existingWords.has(w.toLowerCase()));
}

// Split array into chunks
function chunkArray(array, size) {
  const chunks = [];
  for (let i = 0; i < array.length; i += size) {
    chunks.push(array.slice(i, i + size));
  }
  return chunks;
}

async function getBatchWordDetails(words, apiKey) {
  if (!apiKey) {
    console.warn("No API key available");
    return null;
  }

  const openRouter = new OpenRouter({
    apiKey: apiKey,
    defaultHeaders: {
      "HTTP-Referer": "http://localhost:3000",
      "X-Title": "Word Dictionary Generator",
    },
  });

  const wordList = words.join(", ");
  const prompt = `${SYSTEM_PROMPT}\n\nWords: ${wordList}`;

  try {
    const completion = await openRouter.chat.send({
      model: "mistralai/devstral-2512:free",
      messages: [
        {
          role: "user",
          content: prompt,
        },
      ],
      stream: false,
    });

    const txt = normalize(completion.choices[0].message.content);
    const parsed = JSON.parse(txt);

    // Convert to array format matching existing structure
    const result = [];
    for (const [word, details] of Object.entries(parsed)) {
      result.push({
        [word.toLowerCase()]: {
          meaning: details.meaning || "",
          pronunciation: details.pronunciation || "",
          sentence: details.sentence || "",
        },
      });
    }

    return result;
  } catch (err) {
    console.error(`Failed for batch [${wordList}]: ${err.message}`);
    return null;
  }
}

async function processWordList(nmFile, outFile) {
  console.log(`\n[${nmFile}] Starting processing...`);

  const wordList = await loadJson(nmFile);
  if (!Array.isArray(wordList) || wordList.length === 0) {
    console.log(`[${nmFile}] ⚠️  No words found or invalid JSON`);
    return;
  }
  console.log(`[${nmFile}] Loaded ${wordList.length} words from input file`);

  let existing = Object.keys(await loadJson(outFile));

  const missingWords = pickMissingWords(wordList, existing);
  if (missingWords.length === 0) {
    console.log(`[${nmFile}] ✓ All words already processed`);
    return;
  }

  const apiKey = process.env.OPENROUTER_API_KEY || "";
  if (!apiKey) {
    console.warn(`[${nmFile}] ⚠️  No API key found in OPENROUTER_API_KEY`);
    return;
  }

  console.log(`[${nmFile}] Processing ${missingWords.length} missing words...`);

  // Process words in batches of 10
  const batches = chunkArray(missingWords, 10);
  console.log(
    `[${nmFile}] Split into ${batches.length} batches of up to 10 words`,
  );

  for (let i = 0; i < batches.length; i++) {
    const batch = batches[i];
    console.log(
      `[${nmFile}] Processing batch ${i + 1}/${batches.length} (${batch.length} words)...`,
    );

    const batchResults = await getBatchWordDetails(batch, apiKey);

    if (!batchResults) {
      console.warn(
        `[${nmFile}] ⚠️  Failed to process batch ${i + 1}, skipping...`,
      );
      continue;
    }

    // Append results to existing array
    existing.push(...batchResults);

    // Sort alphabetically by word
    existing.sort((a, b) => Object.keys(a)[0].localeCompare(Object.keys(b)[0]));

    // Save after each batch
    await saveJson(outFile, existing);
    console.log(
      `[${nmFile}] ✓ Batch ${i + 1}/${batches.length} completed and saved`,
    );

    // Sleep between batches to avoid rate limiting
    if (i < batches.length - 1) {
      await sleep(1000);
    }
  }

  console.log(
    `[${nmFile}] Completed processing ${missingWords.length} words in ${batches.length} batches`,
  );
}

async function main() {
  const tasks = [processWordList("common-five-nm.json", "meanings-five.json")];

  await Promise.all(tasks);
  console.log("\n✅ All tasks completed!");
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
