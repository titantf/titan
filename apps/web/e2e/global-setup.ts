// Mints the signed-in storage states (user + admin) for the seeded demo users
// through the server's dev-only test-session script (no Steam round-trip).
// Needs the same DATABASE_URL / BETTER_AUTH_SECRET as the running API and
// HYPE_TEST_SESSIONS=true (scripts/e2e.ts sets both).
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import type { SessionRole } from "./env";
import {
	AUTH_DIR,
	BASE_URL,
	ROLE_USERS,
	SEED_IDS_FILE,
	storageStateFor,
	WEB_DIR,
} from "./env";

export default function globalSetup() {
	if (!existsSync(SEED_IDS_FILE)) {
		throw new Error(
			`Missing ${SEED_IDS_FILE}: seed first (bun run db:seed:demo -- --ids-out ${SEED_IDS_FILE})`
		);
	}
	mkdirSync(AUTH_DIR, { recursive: true });
	for (const [role, key] of Object.entries(ROLE_USERS) as [
		SessionRole,
		string,
	][]) {
		const res = spawnSync(
			"bun",
			[
				"src/scripts/test-session.ts",
				"--user",
				key,
				"--format",
				"storage-state",
				"--origin",
				BASE_URL,
				"--out",
				storageStateFor(role),
			],
			{
				cwd: join(WEB_DIR, "..", "server"),
				env: { ...process.env, HYPE_TEST_SESSIONS: "true" },
				stdio: "inherit",
			}
		);
		if (res.status !== 0) {
			throw new Error(`Could not mint the ${role} session (${key})`);
		}
	}
}
