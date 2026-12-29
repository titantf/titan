// Shared harness of the /api/me/rebirth suites (rebirth.routes.test.ts,
// rebirth-count.routes.test.ts): the real app, Better Auth sessions, players
// and the shop's Legendary Chest.
import { afterAll, beforeAll, expect } from "bun:test";
import { createHmac } from "node:crypto";

import { REBIRTH_PATH } from "@hype/contracts/rebirth";
import {
	rebirthResultSchema,
	rebirthStatusSchema,
} from "@hype/contracts/rebirth-schema";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import { setTestEnv } from "../../testing/test-env";

setTestEnv({ DATABASE_URL: SERVER_TEST_DB_URL, JOBS_ENABLED: "false" });

export const {
	GameServerModel,
	GlobalLineModel,
	InventoryItemModel,
	LedgerEntryModel,
	mongoose,
	ProfileModel,
	RateLimitModel,
	RebirthModel,
	SeasonBadgeModel,
	SessionModel,
	StoreItemModel,
	UserModel,
	XpEntryModel,
} = await import("@hype/db");
const { createApp } = await import("../../app");
const { auth } = await import("../../services");
const { ENV } = await import("../../env.server");
export const { grantProfileXp } = await import("../../services/core/grant-xp");
export const { xpForLevel } = await import("../../services/core/level");

const app = createApp();
const ORIGIN = new URL(ENV.BETTER_AUTH_URL).origin;

export interface TestUser {
	cookie: string;
	id: string;
	steamId: string;
}

/** The Legendary Chest of the shop, set before the first test. */
export const chest = { id: "" };
let seq = 0;

export async function makePlayer(
	score: number,
	extra: Record<string, unknown> = {}
): Promise<TestUser> {
	seq += 1;
	const steamId = String(76_561_198_330_000_000n + BigInt(seq));
	const ctx = await auth.$context;
	const user = await ctx.internalAdapter.createUser(
		{
			email: `${steamId}@steam.invalid`,
			emailVerified: false,
			name: `rebirth-${seq}`,
			steamId,
		},
		{ method: "admin" }
	);
	await ProfileModel.create({
		credits: 12_300,
		gems: 45,
		name: `rebirth-${seq}`,
		score,
		steamId,
		userId: new mongoose.Types.ObjectId(user.id),
		...extra,
	});
	const session = await ctx.internalAdapter.createSession(user.id);
	const signature = createHmac("sha256", ENV.BETTER_AUTH_SECRET)
		.update(session.token)
		.digest("base64");
	return {
		cookie: `hype.session_token=${encodeURIComponent(`${session.token}.${signature}`)}`,
		id: user.id,
		steamId,
	};
}

export const call = (
	method: string,
	as?: TestUser,
	body?: unknown,
	path: string = REBIRTH_PATH,
	headers: Record<string, string> = {}
) =>
	app.request(path, {
		...(body === undefined ? {} : { body: JSON.stringify(body) }),
		headers: {
			"content-type": "application/json",
			origin: ORIGIN,
			...(as ? { cookie: as.cookie } : {}),
			...headers,
		},
		method,
	});

export const status = async (as: TestUser) => {
	const res = await call("GET", as);
	expect(res.status).toBe(200);
	return rebirthStatusSchema.strict().parse(await res.json());
};
/** Without `count` nothing is sent for it, as an older client does. */
export const confirm = async (as: TestUser, from: number, count?: number) => {
	const res = await call("POST", as, { count, from });
	expect(res.status).toBe(200);
	return rebirthResultSchema.strict().parse(await res.json());
};
export const errorOf = async (res: Response) =>
	((await res.json()) as { error: { code: string; message: string } }).error;
export const profileOf = (as: TestUser) =>
	ProfileModel.findOne({ userId: as.id }).lean();
export const chestsOf = async (as: TestUser) => {
	const rows = await InventoryItemModel.find({
		itemId: chest.id,
		userId: as.id,
	}).lean<{ quantity?: number }[]>();
	return rows.reduce((sum, r) => sum + (r.quantity ?? 1), 0);
};
export const chatLines = () => GlobalLineModel.find().lean();

/** Resets the database and adds the shop's chest (call it at the top level). */
export function setupRebirthRoutes(): void {
	beforeAll(async () => {
		await resetTestDatabase();
		await Promise.all([
			UserModel.init(),
			ProfileModel.init(),
			SessionModel.init(),
			GlobalLineModel.init(),
			RebirthModel.init(),
			SeasonBadgeModel.init(),
			XpEntryModel.init(),
			InventoryItemModel.init(),
			LedgerEntryModel.init(),
		]);
		const item = await StoreItemModel.create({
			legacyId: 2518,
			name: "Legendary Chest",
			quality: "legendary",
			type: "chest",
		});
		chest.id = String(item._id);
		await GameServerModel.create({
			address: "203.0.113.20:27015",
			alias: "rebirth",
			host: "titan",
			region: "asia",
		});
	}, 60_000);

	afterAll(async () => {
		await clearTestDatabase();
		await mongoose.disconnect();
	});
}
