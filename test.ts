async function loadJson(path) {
  try {
    const file = Bun.file(path);
    const content = await file.text();
    return JSON.parse(content);
  } catch (err) {
    console.error(`Error loading ${path}:`, err.message);
    return null;
  }
}

async function main() {
  const files = ["common-five.json", "meanings-five.json"];

  console.log("\nWord Count Summary:");
  console.log("=".repeat(40));

  let total = 0;

  for (const filename of files) {
    const data = await loadJson(filename);
    const count = Object.keys(data).length;
    console.log(`${filename.padEnd(25)} ${count} words`);
    total += count;
  }

  console.log("=".repeat(40));
  console.log(`${"TOTAL".padEnd(25)} ${total} words\n`);
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
