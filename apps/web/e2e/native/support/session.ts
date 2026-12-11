// Demo-user sessions for the probe: minted with apps/server `test:session`,
// handed to the app as browser cookies.
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import type { BrowserContext } from "@playwright/test";
import { test } from "@playwright/test";

export const API = process.env.NATIVE_API_URL ?? "http://localhost:3300";
// Playwright transpiles this to CommonJS (apps/web is not "type": "module").
// biome-ignore lint/correctness/noGlobalDirnameFilename: CommonJS under Playwright
const SERVER_DIR = resolve(__dirname, "../../../../server");

interface MintedSession {
	cookieName: string;
	cookieValue: string;
	user: { id: string; name: string };
}

const sessions = new Map<string, MintedSession>();

/** A real Better Auth session for a demo user (apps/server `test:session`). */
function mint(user: string): MintedSession {
	const cached = sessions.get(user);
	if (cached) {
		return cached;
	}
	const out = execFileSync(
		"bun",
		["run", "--silent", "test:session", "--user", user, "--format", "json"],
		{ cwd: SERVER_DIR, env: { ...process.env, HYPE_TEST_SESSIONS: "true" } }
	).toString();
	const session = JSON.parse(out) as MintedSession;
	sessions.set(user, session);
	return session;
}

/**
 * Web equivalent of the SecureStore cookie jar: on web the app sends the
 * browser's cookies (`credentials: "include"`), so the session cookie goes
 * into the context for the API host.
 */
export async function signIn(context: BrowserContext, user: string) {
	const s = mint(user);
	await context.clearCookies();
	await context.addCookies([
		{
			httpOnly: true,
			name: s.cookieName,
			sameSite: "Lax",
			url: API,
			value: s.cookieValue,
		},
	]);
	return s;
}

/**
 * Signs every test of the current describe in as `user`. `acceptDialogs`
 * confirms the app's confirm dialogs (window.confirm on web) by default.
 */
export function signedInAs(user: string, { acceptDialogs = false } = {}) {
	if (acceptDialogs) {
		test.beforeEach(async ({ context, page }) => {
			await signIn(context, user);
			page.on("dialog", (d) => d.accept());
		});
		return;
	}
	test.beforeEach(async ({ context }) => {
		await signIn(context, user);
	});
}
