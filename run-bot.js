import { chromium } from "playwright";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const GAME_URL = "https://www.flappysol.gg/";
const botScript = readFileSync(join(__dirname, "bot.js"), "utf8");

const headed = process.argv.includes("--headed");

console.log(`Launching browser (${headed ? "visible" : "headless"})...`);
console.log(`Game: ${GAME_URL}`);
console.log("Connect your wallet and pay to play if required, then the bot takes over.\n");

const browser = await chromium.launch({ headless: !headed });
const context = await browser.newContext({
  viewport: { width: 520, height: 900 },
});
const page = await context.newPage();

await page.goto(GAME_URL, { waitUntil: "networkidle" });

await page.evaluate(botScript);

console.log("Bot injected. Press Ctrl+C to quit.");

process.on("SIGINT", async () => {
  console.log("\nStopping...");
  await browser.close();
  process.exit(0);
});

if (!headed) {
  console.log(
    "Running headless — use `npm run bot:headed` to watch the browser window."
  );
}

await new Promise(() => {});
