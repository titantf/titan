// Shared setup of the admin service suites (admin.test.ts,
// admin-staff.test.ts): the database lifecycle on the local replica set (the
// shared test database, src/testing/db.ts) and users with a role and balances.
import { afterAll, beforeAll } from "bun:test";

import {
	DeviceSessionModel,
	LedgerEntryModel,
	mongoose,
	NotificationModel,
	ProfileModel,
	RoleGrantModel,
	ServerLogModel,
	SessionModel,
	SiteAlertModel,
	SitePromoModel,
	UserModel,
} from "@hype/db";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import { testEnvOverride } from "../../testing/test-env";

const DB_URL = testEnvOverride("ADMIN_TEST_DATABASE_URL") ?? SERVER_TEST_DB_URL;

let seq = 0;
export async function makeUser(
	role = "user",
	balances: Record<string, number> = {}
) {
	seq += 1;
	const n = seq; // concurrent callers must not see each other's seq
	const steamId = String(76_561_198_000_000_000n + BigInt(n));
	const id = new mongoose.Types.ObjectId();
	const user = await UserModel.create({
		_id: id,
		email: `${steamId}@steam.invalid`,
		name: `Player ${n}`,
		role,
		steamId,
	});
	await ProfileModel.create({
		name: `Player ${n}`,
		steamId,
		userId: id,
		...balances,
	});
	return { id, name: user.name, steamId };
}

/** Connects, resets the database and builds the indexes the suites need (register at the top level). */
export function setupAdminDatabase(): void {
	beforeAll(async () => {
		await mongoose.connect(DB_URL);
		await resetTestDatabase();
		await Promise.all(
			[
				UserModel,
				ProfileModel,
				LedgerEntryModel,
				NotificationModel,
				ServerLogModel,
				SiteAlertModel,
				SitePromoModel,
				RoleGrantModel,
				SessionModel,
				DeviceSessionModel,
			].map((m) => m.createCollection().then(() => m.syncIndexes()))
		);
	}, 60_000);

	afterAll(async () => {
		await clearTestDatabase();
		await mongoose.disconnect();
	});
}
