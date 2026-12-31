// Shared e2e settings. `bun run test:e2e` (scripts/e2e.ts) sets these for a
// fresh build; running `bunx playwright test` directly uses the defaults
// (servers already running on the e2e ports, DB already seeded).
import { join, resolve } from "node:path";

// Playwright transpiles these files to CommonJS (apps/web is not
// "type": "module"), where `import.meta` makes Node reload them as ESM.
// biome-ignore lint/correctness/noGlobalDirnameFilename: CommonJS under Playwright
export const WEB_DIR = resolve(__dirname, "..");
export const APP_DIR = join(WEB_DIR, "src", "app");
export const E2E_DIR = join(WEB_DIR, "e2e");

export const BASE_URL = process.env.E2E_BASE_URL ?? "http://localhost:3101";
/** Written by the seed (`--ids-out`). */
export const SEED_IDS_FILE =
	process.env.E2E_SEED_IDS ?? join(E2E_DIR, ".auth", "seed-ids.json");
export const AUTH_DIR = join(E2E_DIR, ".auth");
export const SCREENSHOT_DIR = join(E2E_DIR, "__screenshots__");
/** Per-visit crawl records (NDJSON), merged into crawl-results.json. */
export const RESULTS_DIR =
	process.env.E2E_RESULTS_DIR ?? join(E2E_DIR, ".results");

export type SessionRole =
	"user" | "user2" | "mod" | "modNew" | "admin" | "root";

/** Storage state per role (signed-out uses none). */
export const storageStateFor = (role: SessionRole) =>
	join(AUTH_DIR, `${role}.json`);

/**
 * Demo users behind each session (keys from the seed's DEMO_PEOPLE): the
 * crawl uses `user` (Pyrolysis) and `admin` (Vexillum); flows that need a
 * second player (coinflip join, market purchase) use `user2` (Sir Sandvich).
 * `mod` (Brickwall) and `modNew` (Nightjar) are the moderators of the admin
 * application flow, which gives them their record. `root` (Titan) is the owner.
 */
export const ROLE_USERS: Record<SessionRole, string> = {
	admin: "u01",
	mod: "u04",
	modNew: "u05",
	root: "root",
	user: "u06",
	user2: "u07",
};

/** https-only demo media (emotes) is served from apps/web/public/demo. */
export const DEMO_CDN = "https://cdn.example.com/hype-demo";

/** The production API's wide events (teed by scripts/e2e.ts). */
export const API_EVENTS_FILE =
	process.env.E2E_API_EVENTS ?? join(E2E_DIR, ".logs", "api-events.jsonl");
