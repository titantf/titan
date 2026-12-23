// Shared harness of the screenshot submission HTTP suites
// (routes/gallery-submissions*.routes.test.ts): the real app with both
// submission buckets kept in memory (or none), signed-in users of any role,
// and a request helper that sends Origin and Idempotency-Key like the web
// client. Test-only; never imported by the app.
import { afterAll, beforeAll, beforeEach, expect } from "bun:test";
import { randomUUID } from "node:crypto";

import {
	GALLERY_SUBMISSION_FIELDS as FIELDS,
	GALLERY_SUBMISSIONS_PATH,
} from "@hype/contracts/gallery-submissions";
import {
	type GallerySubmission,
	gallerySubmissionSchema,
} from "@hype/contracts/gallery-submissions-schemas";

import type { UploadStorage } from "../../../lib/upload-storage";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../../testing/db";
import { setTestEnv } from "../../../testing/test-env";
import { png } from "../../page-background/testing/pictures";

setTestEnv({ DATABASE_URL: SERVER_TEST_DB_URL, JOBS_ENABLED: "false" });

export const db = await import("@hype/db");
const { createApp } = await import("../../../app");
const { auth } = await import("../../../services");
const { ENV } = await import("../../../env.server");
const { sessionUserFactory } = await import("../../../testing/session-users");
const storage = await import("../submissions-storage");

export type SessionUser = import("../../../testing/session-users").SessionUser;

const app = createApp();
const ORIGIN = new URL(ENV.BETTER_AUTH_URL).origin;
/** The public address of the test's media bucket. */
export const PUBLIC_URL = "https://media.example.test";

const newUser = sessionUserFactory(
	{ auth, secret: ENV.BETTER_AUTH_SECRET },
	// This suite's own block of Steam ids.
	{ steamIdBase: 76_561_198_640_000_000n }
);

/** A signed-in player, or staff with `role`. */
export const makeUser = (role = "user"): Promise<SessionUser> => newUser(role);

/** The objects of each bucket, by key. */
export const pending = new Map<string, Uint8Array>();
export const media = new Map<string, Uint8Array>();
/** When true that bucket refuses every write, as an outage would. */
export const failures = { media: false, pending: false };

const memory = (
	objects: Map<string, Uint8Array>,
	bucket: keyof typeof failures
): UploadStorage => ({
	delete: async (key) => {
		await Promise.resolve();
		objects.delete(key);
	},
	get: async (key) => {
		await Promise.resolve();
		const found = objects.get(key);
		return found ? new Uint8Array(found) : null;
	},
	put: async (key, bytes) => {
		await Promise.resolve();
		if (failures[bucket]) {
			throw new Error("bucket unavailable");
		}
		objects.set(key, new Uint8Array(bytes));
	},
});

/** Submissions set up (true, the default) or not configured at all (false). */
export function setOpen(on: boolean): void {
	storage.setSubmissionStores(
		on
			? {
					media: memory(media, "media"),
					mediaUrl: (key) => `${PUBLIC_URL}/${key}`,
					pending: memory(pending, "pending"),
				}
			: null
	);
}

export interface CallOptions {
	form?: FormData;
	json?: unknown;
	/** false sends no Origin, as a cross-site form post would. */
	origin?: boolean;
}

/** A request to `path`; one that starts with "/api" is used as it is. */
export async function call(
	method: string,
	path: string,
	user: SessionUser | null = null,
	{ form, json, origin = true }: CallOptions = {}
): Promise<Response> {
	const headers: Record<string, string> = {};
	if (origin) {
		headers.origin = ORIGIN;
	}
	if (user) {
		headers.cookie = user.cookie;
	}
	if (method !== "GET") {
		headers["idempotency-key"] = randomUUID();
	}
	if (json !== undefined) {
		headers["content-type"] = "application/json";
	}
	const url = path.startsWith("/api")
		? path
		: `${GALLERY_SUBMISSIONS_PATH}${path}`;
	return await app.request(url, {
		body: form ?? (json === undefined ? undefined : JSON.stringify(json)),
		headers,
		method,
	});
}

let widened = 0;
/** A screenshot no other call of this run made (each is a pixel wider). */
export function newShot(): Uint8Array<ArrayBuffer> {
	widened += 1;
	return png(1280 + widened, 720);
}

export interface ShotOptions extends CallOptions {
	caption?: string;
	map?: string;
	name?: string;
	/** null leaves out "I took this screenshot myself". */
	own?: string | null;
	showName?: boolean;
	type?: string;
	/** Every value is sent as its own field; none leaves the tag out. */
	years?: (number | string)[];
}

/** POST `bytes` as `user`, the way the site's form does. */
export function submit(
	user: SessionUser | null,
	bytes: Uint8Array<ArrayBuffer>,
	{
		caption,
		map,
		name = "shot.png",
		own = "true",
		showName,
		type = "image/png",
		years = [new Date().getUTCFullYear()],
		...options
	}: ShotOptions = {}
): Promise<Response> {
	const form = new FormData();
	form.set(FIELDS.file, new File([bytes], name, { type }));
	if (caption !== undefined) {
		form.set(FIELDS.caption, caption);
	}
	if (map !== undefined) {
		form.set(FIELDS.map, map);
	}
	if (own !== null) {
		form.set(FIELDS.own, own);
	}
	if (showName !== undefined) {
		form.set(FIELDS.showName, String(showName));
	}
	for (const year of years) {
		form.append(FIELDS.year, String(year));
	}
	return call("POST", "", user, { ...options, form });
}

/** Sends a screenshot in and answers the contract-checked body. */
export async function submitted(
	user: SessionUser,
	options: ShotOptions = {},
	bytes: Uint8Array<ArrayBuffer> = newShot()
): Promise<GallerySubmission> {
	const res = await submit(user, bytes, options);
	if (res.status !== 201) {
		throw new Error(`expected 201, got ${res.status}: ${await res.text()}`);
	}
	return gallerySubmissionSchema.parse(await res.json());
}

/** Accept submission `id` as `staff`. */
export const accept = (
	staff: SessionUser | null,
	id: string,
	json: object = {}
): Promise<Response> => call("POST", `/admin/${id}/accept`, staff, { json });

/** Reject submission `id` as `staff`. */
export const reject = (
	staff: SessionUser | null,
	id: string,
	json: object = { reason: "low_quality" }
): Promise<Response> => call("POST", `/admin/${id}/reject`, staff, { json });

/** Asserts an error answer's status and code; answers its message. */
export async function expectError(
	res: Response,
	status: number,
	code: string
): Promise<string> {
	const { error } = (await res.json()) as {
		error: { code: string; message: string };
	};
	expect([res.status, error.code]).toEqual([status, code]);
	return error.message;
}

/** The player's notifications, as title and message, oldest first. */
export async function inbox(user: SessionUser): Promise<string[]> {
	const rows = await db.NotificationModel.find({ recipientId: user.id })
		.sort({ _id: 1 })
		.lean<{ message: string; title: string }[]>();
	return rows.map((row) => `${row.title}: ${row.message}`);
}

/** Admin XP pay notes (services/admin-xp) are logged beside the decision. */
const ADMIN_XP_LINE = / team XP: /;

/** Lines of the staff log with `text` in them (not admin XP notes). */
export const staffLog = (text: string): Promise<number> =>
	db.ServerLogModel.countDocuments({
		message: {
			$not: ADMIN_XP_LINE,
			$regex: text.replace(/[^\w ]/g, "\\$&"),
		},
	});

/** Database hooks and fresh, working buckets before every test. */
export function registerSubmissionSuite(): void {
	beforeAll(async () => {
		await resetTestDatabase();
	}, 60_000);

	beforeEach(() => {
		pending.clear();
		media.clear();
		failures.media = false;
		failures.pending = false;
		setOpen(true);
	});

	afterAll(async () => {
		storage.setSubmissionStores(undefined);
		await clearTestDatabase();
		await db.mongoose.disconnect();
	}, 60_000);
}
