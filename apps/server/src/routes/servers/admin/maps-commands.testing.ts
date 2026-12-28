// Test harness shared by the maps manager and commands manager suites
// (./map-library.test, ./map-requests.test, ./commands.test): the servers
// admin router with a signed-in staff member of a given role, on the test
// database. Import it first; it sets the environment before the app loads.
import type { Hono as HonoType } from "hono";

import type { AppEnv } from "../../../lib/http";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../../testing/db";
import { setTestEnv, testEnvOverride } from "../../../testing/test-env";

const DB_URL =
	testEnvOverride("TEST_DATABASE_URL_SERVERS_MAPS_COMMANDS") ??
	SERVER_TEST_DB_URL;
setTestEnv({ DATABASE_URL: DB_URL, JOBS_ENABLED: "false" });

export const db = await import("@hype/db");
const { Hono } = await import("hono");
const { onError } = await import("../../../lib/http");
const { adminRoutes } = await import("../admin");

const { mongoose, ProfileModel, ServerLogModel } = db;

export const STAFF_ID = new mongoose.Types.ObjectId();
export const PLAYER_ID = new mongoose.Types.ObjectId();
export const STAFF_STEAM = "76561198000004321";
export const PLAYER_STEAM = "76561198000000042";

/** The servers admin router, with a staff member of `role` signed in. */
export function buildApp(role: string): HonoType<AppEnv> {
	const app = new Hono<AppEnv>();
	app.use(async (c, next) => {
		c.set("user", {
			id: String(STAFF_ID),
			name: "Staff",
			role,
		} as unknown as NonNullable<AppEnv["Variables"]["user"]>);
		c.set("profile", {
			_id: new mongoose.Types.ObjectId(),
			name: "Staff",
			steamId: STAFF_STEAM,
			userId: STAFF_ID,
		} as unknown as NonNullable<AppEnv["Variables"]["profile"]>);
		// onError writes a 500 to the request's log, a staff action its name.
		const silent = () => undefined;
		const log = { error: silent, set: silent, warn: silent };
		c.set("log", log as unknown as AppEnv["Variables"]["log"]);
		await next();
	});
	app.route("/admin", adminRoutes);
	app.onError(onError);
	return app;
}

export const send = (
	app: HonoType<AppEnv>,
	method: string,
	path: string,
	body?: unknown
) =>
	app.request(path, {
		...(body === undefined ? {} : { body: JSON.stringify(body) }),
		headers: {
			"content-type": "application/json",
			"idempotency-key": crypto.randomUUID(),
		},
		method,
	});

export const errorCode = async (res: Response) =>
	((await res.json()) as { error?: { code?: string } }).error?.code;

/** Staff log messages, oldest first. */
export const logMessages = async () =>
	(await ServerLogModel.find({}).sort({ _id: 1 }).lean()).map((l) => l.message);

/** Call in `beforeAll`: connect and give the file a clean, indexed database. */
export async function connect() {
	if (mongoose.connection.readyState === 0) {
		await mongoose.connect(DB_URL);
	}
	await mongoose.connection.asPromise();
	await resetTestDatabase();
}

/** Call in `beforeEach`: empty database with the staff member and one player. */
export async function freshData() {
	await clearTestDatabase();
	await ProfileModel.create([
		{ name: "Staff", steamId: STAFF_STEAM, userId: STAFF_ID },
		{ name: "Requester", steamId: PLAYER_STEAM, userId: PLAYER_ID },
	]);
}

/** Call in `afterAll`. */
export async function disconnect() {
	await clearTestDatabase();
	await mongoose.disconnect();
}
