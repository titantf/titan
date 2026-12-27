// Settings the app keeps from its first load: constants of a module, or a file
// source made once. In a process that runs many test files (shared-process.ts)
// they are set before the app loads, to the values the suites that need them use.
// A suite that needs another value fails there and runs again on its own.
import { join } from "node:path";

/** The webhook secret of routes/github.routes.test.ts. */
export const GITHUB_TEST_SECRET = "github-webhook-test-secret-0123456789abcdef";

export async function sharedSettings(): Promise<Record<string, string>> {
	const { TOKEN_HASHES } = await import("../services/discord-bot/test-helpers");
	const tf2 = join(import.meta.dir, "../services/tf2");
	return {
		DISCORD_BOT_API_TOKEN_SHA256: TOKEN_HASHES,
		GITHUB_WEBHOOK_SECRET: GITHUB_TEST_SECRET,
		TF2_CATALOG_DIR: join(tf2, "creations/testing/catalog"),
		TF2_HUD_BASE_DIR: join(tf2, "hud/testing/base"),
	};
}
