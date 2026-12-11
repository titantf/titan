// HTTP checks of the HUD builder (GET /api/hud/defaults, POST
// /api/hud/compile) over a small fixture HUD base
// (services/tf2/hud/testing/base): the exact answers, the contract's size and
// field limits, unknown keys, the per-account rate limits (per address signed
// out), both routes open to signed-out and signed-in callers alike, and both
// off (404) while an admin has the HUD builder switched off.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import { join } from "node:path";

import { rateLimitSubjectIp } from "@hype/contracts/client-ip";
import {
	TF2_HUD_COMPILE_PATH,
	TF2_HUD_DEFAULTS_CACHE_SECONDS,
	TF2_HUD_DEFAULTS_PATH,
	TF2_HUD_LIMITS,
	TF2_HUD_ZIP_TYPE,
} from "@hype/contracts/tf2-hud";
import type { HudLayoutInput } from "@hype/tf-hud";
import { HUD_LAYOUT_VERSION } from "@hype/tf-hud";
import { readZip } from "@hype/tf-hud/server";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../testing/db";
import { setTestEnv } from "../testing/test-env";

/** TF2's HUD files as far as these checks need them. */
const HUD_BASE_DIR = join(import.meta.dir, "../services/tf2/hud/testing/base");
const PATCH_VERSION = "8835751";
/** The buckets of both HUD limits. */
const HUD_LIMIT_KEYS = /^tf2\.hud\./u;

setTestEnv({
	DATABASE_URL: SERVER_TEST_DB_URL,
	JOBS_ENABLED: "false",
	TF2_HUD_BASE_DIR: HUD_BASE_DIR,
});

const db = await import("@hype/db");
const { createApp } = await import("../app");
const { auth } = await import("../services");
const { ENV } = await import("../env.server");
const { memoryRateLimits } = await import("../lib/rate-limit");
const { clearFlagsCache, setFlag } = await import("../services/core/flags");
const { sessionUserFactory } = await import("../testing/session-users");
const { HUD_RATE_LIMITS } = await import("./tf2-hud");

type SessionUser = import("../testing/session-users").SessionUser;

const app = createApp();
const ORIGIN = new URL(ENV.BETTER_AUTH_URL).origin;
const newUser = sessionUserFactory(
	{ auth, secret: ENV.BETTER_AUTH_SECRET },
	// This suite's own block of Steam ids.
	{ steamIdBase: 76_561_198_540_000_000n }
);

interface CallOptions {
	body?: string | FormData;
	/** The client address, as the edge proxy would append it. */
	ip: string;
	type?: string;
	user?: SessionUser | null;
}

async function call(
	method: "GET" | "POST",
	path: string,
	{ body, ip, type, user: caller = null }: CallOptions
): Promise<Response> {
	const headers: Record<string, string> = {
		origin: ORIGIN,
		"x-forwarded-for": ip,
	};
	if (type) {
		headers["content-type"] = type;
	}
	if (caller) {
		headers.cookie = caller.cookie;
	}
	return await app.request(path, { body, headers, method });
}

const defaults = (options: CallOptions) =>
	call("GET", TF2_HUD_DEFAULTS_PATH, options);

const compileJson = (layout: unknown, options: CallOptions) =>
	call("POST", TF2_HUD_COMPILE_PATH, {
		...options,
		body: JSON.stringify(layout),
		type: "application/json",
	});

const compileForm = (form: FormData, options: CallOptions) =>
	call("POST", TF2_HUD_COMPILE_PATH, { ...options, body: form });

interface ErrorBody {
	error: {
		code: string;
		details?: { issues?: { message: string; path: string }[] };
		message: string;
	};
}

async function expectError(
	res: Response,
	status: number,
	code: string
): Promise<ErrorBody["error"]> {
	const { error } = (await res.json()) as ErrorBody;
	expect([res.status, error.code]).toEqual([status, code]);
	return error;
}

const LAYOUT: HudLayoutInput = {
	name: "Test HUD",
	schemaVersion: HUD_LAYOUT_VERSION,
};

/** The fixture's health panel as the defaults describe it. */
const HEALTH_DEFAULTS = {
	parts: {
		bonus: {},
		cross: {},
		crossBg: {},
		max: {},
		value: {
			fgcolor: "TanDark",
			font: "HudClassHealth",
			tall: "18",
			textAlignment: "center",
			wide: "50",
			xpos: "76",
			ypos: "52",
		},
	},
	settings: {},
	tall: "120",
	visible: "1",
	wide: "250",
	xpos: "0",
	ypos: "r120",
};

/** Fills the window of one limit for the caller, so the next request is 429. */
async function exhaust(
	name: keyof typeof HUD_RATE_LIMITS,
	caller: { ip: string; user?: SessionUser | null }
): Promise<void> {
	const limit = HUD_RATE_LIMITS[name];
	const subject = caller.user
		? `u:${caller.user.id}`
		: `ip:${rateLimitSubjectIp(caller.ip)}`;
	const bucket = `${limit.key}:${subject}`;
	if ("store" in limit && limit.store === "memory") {
		for (let hit = 0; hit < limit.max; hit += 1) {
			memoryRateLimits.hit(bucket, limit.windowMs);
		}
		return;
	}
	await db.RateLimitModel.updateOne(
		{ key: bucket },
		{
			$set: {
				count: limit.max,
				resetAt: new Date(Date.now() + limit.windowMs),
			},
		},
		{ upsert: true }
	);
}

async function expectLimited(res: Response): Promise<void> {
	await expectError(res, 429, "RATE_LIMITED");
	expect(Number(res.headers.get("retry-after"))).toBeGreaterThan(0);
}

let user: SessionUser;

beforeAll(async () => {
	await resetTestDatabase();
	user = await newUser("user");
}, 60_000);

beforeEach(async () => {
	await db.RateLimitModel.deleteMany({ key: HUD_LIMIT_KEYS });
});

afterAll(async () => {
	await clearTestDatabase();
	await db.mongoose.disconnect();
}, 60_000);

describe("GET /api/hud/defaults", () => {
	test("answers where TF2 puts every panel, signed out and signed in alike", async () => {
		const signedOut = await defaults({ ip: "198.51.100.40" });
		expect(signedOut.status).toBe(200);
		expect(signedOut.headers.get("cache-control")).toContain(
			`max-age=${TF2_HUD_DEFAULTS_CACHE_SECONDS}`
		);
		const body = (await signedOut.json()) as {
			defaults: Record<string, Record<string, unknown>>;
			patchVersion: string;
			schemaVersion: number;
		};
		expect(Object.keys(body).toSorted()).toEqual([
			"defaults",
			"patchVersion",
			"schemaVersion",
		]);
		expect(body.patchVersion).toBe(PATCH_VERSION);
		expect(body.schemaVersion).toBe(HUD_LAYOUT_VERSION);
		expect(Object.keys(body.defaults).toSorted()).toEqual(
			[
				"classes",
				"freezecam",
				"game",
				"menu",
				"mvm",
				"scores",
				"spectator",
				"team",
				"winpanel",
			].toSorted()
		);
		expect(body.defaults.game).toEqual(
			expect.objectContaining({ health: HEALTH_DEFAULTS })
		);
		const signedIn = await defaults({ ip: "198.51.100.41", user });
		expect(signedIn.status).toBe(200);
		expect(await signedIn.json()).toEqual(body);
	});

	test("an unknown query key is 400", async () => {
		await expectError(
			await call("GET", `${TF2_HUD_DEFAULTS_PATH}?screen=game`, {
				ip: "198.51.100.42",
			}),
			400,
			"VALIDATION_ERROR"
		);
	});

	test("429 per address signed out; another address is not held", async () => {
		const ip = "198.51.100.43";
		await exhaust("defaults", { ip });
		await expectLimited(await defaults({ ip }));
		expect((await defaults({ ip: "198.51.100.44" })).status).toBe(200);
	});

	test("429 per account signed in, on any address", async () => {
		const reader = await newUser("user");
		await exhaust("defaults", { ip: "198.51.100.45", user: reader });
		await expectLimited(await defaults({ ip: "198.51.100.46", user: reader }));
		// The address's signed-out count is its own.
		expect((await defaults({ ip: "198.51.100.46" })).status).toBe(200);
	});
});

describe("POST /api/hud/compile", () => {
	test("answers the HUD as a zip, signed out and signed in alike", async () => {
		for (const caller of [
			{ ip: "198.51.100.50" },
			{ ip: "198.51.100.51", user },
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: one caller at a time
			const res = await compileJson(LAYOUT, caller);
			expect(res.status).toBe(200);
			expect(res.headers.get("content-type")).toBe(TF2_HUD_ZIP_TYPE);
			expect(res.headers.get("cache-control")).toBe("no-store");
			expect(res.headers.get("content-disposition")).toBe(
				'attachment; filename="test-hud-hud.zip"'
			);
			const files = [
				...readZip(new Uint8Array(await res.arrayBuffer())).keys(),
			];
			expect(files.length).toBeGreaterThan(0);
			expect(files.every((path) => path.startsWith("test-hud-hud/"))).toBe(
				true
			);
		}
	});

	test("multipart with the layout as a text field is the same HUD", async () => {
		const form = new FormData();
		form.set("layout", JSON.stringify(LAYOUT));
		const res = await compileForm(form, { ip: "198.51.100.52" });
		expect(res.status).toBe(200);
		expect(res.headers.get("content-type")).toBe(TF2_HUD_ZIP_TYPE);
	});

	test("400 on the layout's limits and on unknown keys", async () => {
		const ip = "198.51.100.53";
		// Each refused layout, and what its issue names.
		const refused: [unknown, string][] = [
			[{ ...LAYOUT, owner: "someone" }, '"owner"'],
			[{ ...LAYOUT, theme: { colours: {}, extra: 1, fonts: {} } }, '"extra"'],
			[{ ...LAYOUT, name: "x".repeat(49) }, "name"],
			[{ ...LAYOUT, name: 'Say "hi"' }, "name"],
			[{ ...LAYOUT, schemaVersion: HUD_LAYOUT_VERSION + 1 }, "schemaVersion"],
		];
		for (const [layout, named] of refused) {
			// biome-ignore lint/performance/noAwaitInLoops: one request at a time
			const error = await expectError(
				await compileJson(layout, { ip }),
				400,
				"HUD_LAYOUT_INVALID"
			);
			const issues = (error.details?.issues ?? []).map(
				(issue) => `${issue.path} ${issue.message}`
			);
			expect(issues.some((issue) => issue.includes(named))).toBe(true);
		}
	});

	test("400 on a request the compiler does not read", async () => {
		const ip = "198.51.100.54";
		await expectError(
			await call("POST", `${TF2_HUD_COMPILE_PATH}?debug=1`, {
				body: JSON.stringify(LAYOUT),
				ip,
				type: "application/json",
			}),
			400,
			"VALIDATION_ERROR"
		);
		await expectError(
			await call("POST", TF2_HUD_COMPILE_PATH, {
				body: "{not json",
				ip,
				type: "application/json",
			}),
			400,
			"HUD_REQUEST_INVALID"
		);
		const unknownField = new FormData();
		unknownField.set("layout", JSON.stringify(LAYOUT));
		unknownField.set("owner", "someone");
		await expectError(
			await compileForm(unknownField, { ip }),
			400,
			"HUD_REQUEST_INVALID"
		);
		const twoLayouts = new FormData();
		twoLayouts.append("layout", JSON.stringify(LAYOUT));
		twoLayouts.append("layout", JSON.stringify(LAYOUT));
		await expectError(
			await compileForm(twoLayouts, { ip }),
			400,
			"HUD_REQUEST_INVALID"
		);
		const tooManyFonts = new FormData();
		tooManyFonts.set("layout", JSON.stringify(LAYOUT));
		for (let index = 0; index <= TF2_HUD_LIMITS.fonts; index += 1) {
			tooManyFonts.set(`font:f${index}`, new File(["x"], `f${index}.ttf`));
		}
		await expectError(
			await compileForm(tooManyFonts, { ip }),
			400,
			"HUD_REQUEST_INVALID"
		);
		await expectError(
			await call("POST", TF2_HUD_COMPILE_PATH, {
				body: "name=x",
				ip,
				type: "text/plain",
			}),
			415,
			"UNSUPPORTED_MEDIA_TYPE"
		);
	});

	test("413 on a layout or a body over the limits", async () => {
		const ip = "198.51.100.55";
		await expectError(
			await compileJson(
				{ ...LAYOUT, padding: "x".repeat(TF2_HUD_LIMITS.layoutBytes) },
				{ ip }
			),
			413,
			"HUD_REQUEST_INVALID"
		);
		await expectError(
			await call("POST", TF2_HUD_COMPILE_PATH, {
				body: "x".repeat(TF2_HUD_LIMITS.bodyBytes + 1),
				ip,
				type: "application/json",
			}),
			413,
			"PAYLOAD_TOO_LARGE"
		);
	});

	test("429 per address signed out; another address is not held", async () => {
		const ip = "198.51.100.56";
		await exhaust("compile", { ip });
		await expectLimited(await compileJson(LAYOUT, { ip }));
		expect((await compileJson(LAYOUT, { ip: "198.51.100.57" })).status).toBe(
			200
		);
	});

	test("429 per account signed in, on any address", async () => {
		const builder = await newUser("user");
		await exhaust("compile", { ip: "198.51.100.58", user: builder });
		await expectLimited(
			await compileJson(LAYOUT, { ip: "198.51.100.59", user: builder })
		);
		// The address's signed-out count is its own.
		expect((await compileJson(LAYOUT, { ip: "198.51.100.59" })).status).toBe(
			200
		);
	});
});

describe("the hudBuilder flag", () => {
	test("switched off, both routes answer 404 to everyone; on again, 200", async () => {
		await setFlag("hudBuilder", false, user.id);
		try {
			const ip = "198.51.100.60";
			await expectError(await defaults({ ip }), 404, "NOT_FOUND");
			await expectError(await defaults({ ip, user }), 404, "NOT_FOUND");
			await expectError(await compileJson(LAYOUT, { ip }), 404, "NOT_FOUND");
			await expectError(
				await compileJson(LAYOUT, { ip, user }),
				404,
				"NOT_FOUND"
			);
		} finally {
			await db.FeatureFlagModel.deleteMany({ key: "hudBuilder" });
			clearFlagsCache();
		}
		const back = await defaults({ ip: "198.51.100.61" });
		expect(back.status).toBe(200);
	});
});
