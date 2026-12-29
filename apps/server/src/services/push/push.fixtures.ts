// Shared by the mobile push suites: the app, signed-in users, devices and a
// mocked Expo client. It sets the test environment first, so a suite loads
// server modules with `await import`, after this file.
// Test-only; never imported by the app.
import { afterAll, beforeAll } from "bun:test";
import { createHmac, randomUUID } from "node:crypto";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";

const DB_URL = process.env.MOBILE_TEST_DATABASE_URL ?? SERVER_TEST_DB_URL;
process.env.DATABASE_URL = DB_URL;
process.env.JOBS_ENABLED = "false";

const { Expo } = await import("expo-server-sdk");
type ExpoPushMessage = import("expo-server-sdk").ExpoPushMessage;
type ExpoPushTicket = import("expo-server-sdk").ExpoPushTicket;
type ExpoPushReceipt = import("expo-server-sdk").ExpoPushReceipt;
const { IDEMPOTENCY_HEADER } = await import("@hype/contracts");
const {
	FavoriteServerModel,
	GameServerModel,
	IdempotencyRecordModel,
	mongoose,
	NotificationModel,
	ProfileModel,
	PushOnceModel,
	PushTicketModel,
	PushTokenModel,
	RateLimitModel,
	ServerLiveModel,
	UserModel,
} = await import("@hype/db");
const { createApp } = await import("../../app");
const { auth } = await import("../../services");
const { ENV } = await import("../../env.server");

type PushClient = import("./sender").PushClient;

const app = createApp();
const ORIGIN = new URL(ENV.BETTER_AUTH_URL).origin;

/* --------------------------------- helpers -------------------------------- */

interface TestUser {
	cookie: string;
	id: string;
	sessionId: string;
	steamId: string;
}

let seq = 0;
export async function makeUser(): Promise<TestUser> {
	seq += 1;
	const steamId = String(76_561_198_300_000_000n + BigInt(seq));
	const ctx = await auth.$context;
	const user = await ctx.internalAdapter.createUser(
		{
			email: `${steamId}@steam.invalid`,
			emailVerified: false,
			name: `mobile-${seq}`,
			steamId,
		},
		{ method: "admin" }
	);
	await ProfileModel.create({
		name: `mobile-${seq}`,
		steamId,
		userId: new mongoose.Types.ObjectId(user.id),
	});
	return await signIn({ id: user.id, steamId });
}

/** One more session of the same player: another device, or signed in again. */
export async function signIn({
	id,
	steamId,
}: Pick<TestUser, "id" | "steamId">): Promise<TestUser> {
	const ctx = await auth.$context;
	const session = await ctx.internalAdapter.createSession(id);
	const signature = createHmac("sha256", ENV.BETTER_AUTH_SECRET)
		.update(session.token)
		.digest("base64");
	return {
		cookie: `hype.session_token=${encodeURIComponent(`${session.token}.${signature}`)}`,
		id,
		sessionId: session.id,
		steamId,
	};
}

export const call = (
	method: string,
	path: string,
	user: TestUser | null,
	body?: unknown
) =>
	app.request(path, {
		...(body === undefined ? {} : { body: JSON.stringify(body) }),
		headers: {
			"content-type": "application/json",
			origin: ORIGIN,
			...(user ? { cookie: user.cookie } : {}),
			[IDEMPOTENCY_HEADER]: randomUUID(),
		},
		method,
	});

export const errorCode = async (res: Response) =>
	((await res.json()) as { error: { code: string } }).error.code;

let tokenSeq = 0;
export const newToken = () => {
	tokenSeq += 1;
	return `ExponentPushToken[test${String(tokenSeq).padStart(8, "0")}xyz]`;
};

/** Mocked Expo client: real chunking, scripted tickets/receipts. */
export function mockExpo(
	options: {
		failChunk?: number;
		/** Reject any chunk mixing these "projects" (token → experience id). */
		projectOf?: (token: string) => string;
		receipts?: Record<string, ExpoPushReceipt>;
		ticketFor?: (message: ExpoPushMessage, index: number) => ExpoPushTicket;
	} = {}
) {
	const real = new Expo();
	const chunks: ExpoPushMessage[][] = [];
	const receiptCalls: string[][] = [];
	let counter = 0;
	const client: PushClient = {
		chunkPushNotificationReceiptIds: (ids) =>
			real.chunkPushNotificationReceiptIds(ids),
		chunkPushNotifications: (messages) => real.chunkPushNotifications(messages),
		getPushNotificationReceiptsAsync: (ids) => {
			receiptCalls.push(ids);
			const out: Record<string, ExpoPushReceipt> = {};
			for (const id of ids) {
				const receipt = options.receipts?.[id];
				if (receipt) {
					out[id] = receipt;
				}
			}
			return Promise.resolve(out);
		},
		sendPushNotificationsAsync: (chunk) => {
			chunks.push(chunk);
			if (options.failChunk === chunks.length) {
				return Promise.reject(new Error("network down"));
			}
			if (options.projectOf) {
				const details: Record<string, string[]> = {};
				for (const message of chunk) {
					const to = message.to as string;
					const project = options.projectOf(to);
					details[project] = [...(details[project] ?? []), to];
				}
				if (Object.keys(details).length > 1) {
					// Same shape expo-server-sdk throws for this API error.
					const error = Object.assign(
						new Error(
							"All push notification messages must be for the same project"
						),
						{ code: "PUSH_TOO_MANY_EXPERIENCE_IDS", details }
					);
					return Promise.reject(error);
				}
			}
			return Promise.resolve(
				chunk.map((message, index) => {
					counter += 1;
					return (
						options.ticketFor?.(message, index) ?? {
							id: `receipt-${counter}`,
							status: "ok" as const,
						}
					);
				})
			);
		},
	};
	return {
		chunks,
		client,
		get messages() {
			return chunks.flat();
		},
		receiptCalls,
	};
}

export async function addDevice(user: TestUser, token = newToken()) {
	await PushTokenModel.create({
		platform: "android",
		sessionId: new mongoose.Types.ObjectId(user.sessionId),
		token,
		userId: new mongoose.Types.ObjectId(user.id),
	});
	return token;
}

/** A clean database before, and a closed connection after, each test file. */
export function registerPushSuite(): void {
	beforeAll(async () => {
		await resetTestDatabase();
		await Promise.all([
			UserModel.init(),
			ProfileModel.init(),
			NotificationModel.init(),
			PushTokenModel.init(),
			PushTicketModel.init(),
			PushOnceModel.init(),
			FavoriteServerModel.init(),
			IdempotencyRecordModel.init(),
			RateLimitModel.init(),
			GameServerModel.init(),
			ServerLiveModel.init(),
		]);
	}, 60_000);

	afterAll(async () => {
		await clearTestDatabase();
		await mongoose.disconnect();
	});
}
