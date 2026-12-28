// Shared harness of the browser and launcher notification suites (#1532): the
// real app with a throwaway server key, signed-in players, their browsers and
// launchers, notifications in the bell, and push services that are faked (no
// network). Test-only; never imported by the app.
import { afterAll, beforeAll, beforeEach } from "bun:test";
import { createECDH, randomBytes, randomUUID } from "node:crypto";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../../testing/db";
import { setTestEnv, testEnvOverride } from "../../../testing/test-env";

const newPair = () => {
	const curve = createECDH("prime256v1");
	curve.generateKeys();
	const own = curve.getPrivateKey();
	return {
		own: Buffer.concat([Buffer.alloc(32 - own.length), own]).toString(
			"base64url"
		),
		shared: curve.getPublicKey("base64url"),
	};
};
/** The server's key pair of this run. */
export const serverKeys = newPair();

const SETTINGS = {
	CLIENT_IP_HEADER: "x-real-ip",
	DATABASE_URL:
		testEnvOverride("MOBILE_TEST_DATABASE_URL") ?? SERVER_TEST_DB_URL,
	JOBS_ENABLED: "false",
	VAPID_PRIVATE_KEY: serverKeys.own,
	VAPID_PUBLIC_KEY: serverKeys.shared,
};
setTestEnv(SETTINGS);

export const db = await import("@hype/db");
const { IDEMPOTENCY_HEADER } = await import("@hype/contracts");
const { createApp } = await import("../../../app");
const { auth } = await import("../../../services");
const { ENV } = await import("../../../env.server");
export const { networkKey } = await import("../../../lib/network-key");
const { createProfileUser, sessionCookie } = await import(
	"../../../testing/session-users"
);
const { LAUNCHER_FRESH_MS } = await import("../../live/launcher-presence");
const { dispatchPendingPushes } = await import("../dispatch");
const { registerWebPush } = await import("../web-subscriptions");

const {
	LauncherPresenceModel,
	mongoose,
	NotificationModel,
	ProfileModel,
	PushTokenModel,
	RateLimitModel,
	SessionModel,
	UserModel,
	WebPushSubscriptionModel,
} = db;

const app = createApp();
const ORIGIN = new URL(ENV.BETTER_AUTH_URL).origin;
/** The address players and their launchers are at, unless told otherwise. */
export const HOME = "198.51.100.7";
/** Another network. */
export const ELSEWHERE = "203.0.113.9";

export interface Player {
	cookie: string;
	id: string;
	sessionId: string;
	steamId: string;
}

let seq = 0;
export async function newSession(userId: string) {
	const ctx = await auth.$context;
	const session = await ctx.internalAdapter.createSession(userId);
	return {
		cookie: sessionCookie(session.token, ENV.BETTER_AUTH_SECRET),
		sessionId: session.id,
	};
}

export async function makePlayer(): Promise<Player> {
	seq += 1;
	const user = await createProfileUser(
		{ auth },
		{
			name: `web-push-${seq}`,
			role: "user",
			steamId: String(76_561_198_500_000_000n + BigInt(seq)),
		}
	);
	return {
		...(await newSession(user.id)),
		id: user.id,
		steamId: user.steamId,
	};
}

export const setPrefs = (player: Player, prefs: Record<string, unknown>) =>
	ProfileModel.updateOne(
		{ userId: player.id },
		{
			$set: Object.fromEntries(
				Object.entries(prefs).map(([k, v]) => [`notificationPrefs.${k}`, v])
			),
		}
	);

let endpointSeq = 0;
export const newBrowser = (host = "fcm.googleapis.com", phone = false) => {
	endpointSeq += 1;
	return {
		endpoint: `https://${host}/send/${endpointSeq}`,
		keys: {
			auth: randomBytes(16).toString("base64url"),
			p256dh: newPair().shared,
		},
		phone,
	};
};

/** Turn notifications on in a browser of `player`; returns its endpoint. */
export async function addBrowser(
	player: Player,
	{
		host,
		ip = HOME,
		phone,
		sessionId = player.sessionId,
	}: { host?: string; ip?: string; phone?: boolean; sessionId?: string } = {}
): Promise<string> {
	const input = newBrowser(host, phone);
	await registerWebPush(
		{ network: networkKey(ip), sessionId, userId: player.id },
		input
	);
	return input.endpoint;
}

export const runLauncher = (
	player: Player,
	ip = HOME,
	freshMs = LAUNCHER_FRESH_MS
) =>
	LauncherPresenceModel.create({
		expiresAt: new Date(Date.now() + freshMs),
		network: networkKey(ip),
		userId: player.id,
	});

interface BellRow {
	category?: "activity" | "market" | "support";
	message?: string;
	payload?: { href: string };
	push?: boolean;
	read?: boolean;
	type?: string;
}

/** A notification in the bell, as any part of the server creates one. */
export async function bell(player: Player, row: BellRow = {}): Promise<string> {
	const doc = await NotificationModel.create({
		category: "trading",
		message: "You received a trade offer.",
		recipientId: player.id,
		title: "Trade offer",
		type: "trade.received",
		...row,
	});
	return String(doc._id);
}

/** Push services that answer `status` and remember who was called. */
export function fakeServices(status: number | ((url: string) => number) = 201) {
	const calls: string[] = [];
	return {
		calls,
		send: (url: string) => {
			calls.push(url);
			return Promise.resolve({
				status: typeof status === "number" ? status : status(url),
			});
		},
	};
}

export async function dispatch(status?: Parameters<typeof fakeServices>[0]) {
	const services = fakeServices(status);
	const stats = await dispatchPendingPushes({ webFetch: services.send });
	return { calls: services.calls, stats };
}

export const shownIn = async (endpoint: string): Promise<string[]> => {
	const row = await WebPushSubscriptionModel.findOne({ endpoint }).lean();
	return (row?.shown ?? []).map(String);
};

export const call = (
	method: string,
	path: string,
	player: Player | null,
	body?: unknown
) =>
	app.request(path, {
		...(body === undefined ? {} : { body: JSON.stringify(body) }),
		headers: {
			"content-type": "application/json",
			origin: ORIGIN,
			"x-real-ip": HOME,
			...(player ? { cookie: player.cookie } : {}),
			[IDEMPOTENCY_HEADER]: randomUUID(),
		},
		method,
	});

export const errorCode = async (res: Response) =>
	((await res.json()) as { error: { code: string } }).error.code;

/** A clean database for the suite and an empty push queue for every test. */
export function setupPushDatabase(): void {
	// This file loads once in a process that runs many test files, and the
	// settings are put back before each of them (testing/shared-process.ts).
	setTestEnv(SETTINGS);
	beforeAll(async () => {
		await resetTestDatabase();
		await Promise.all(
			[
				LauncherPresenceModel,
				NotificationModel,
				ProfileModel,
				PushTokenModel,
				RateLimitModel,
				SessionModel,
				UserModel,
				WebPushSubscriptionModel,
			].map((model) => model.init())
		);
	}, 60_000);

	beforeEach(async () => {
		await NotificationModel.updateMany({ push: true }, { $unset: { push: 1 } });
	});

	afterAll(async () => {
		await clearTestDatabase();
		await mongoose.disconnect();
	});
}
