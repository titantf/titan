/// <reference types="bun" />

// A staff request the API refuses with "set it up" or "confirm it's you"
// (#484): the api client asks through packages/site/src/lib/two-step-confirm.ts
// and sends the same request again after a yes.

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { IDEMPOTENCY_HEADER } from "@hype/contracts/idempotency";
import {
	type ConfirmReason,
	TWO_STEP_CONFIRM_CODE,
	TWO_STEP_SETUP_CODE,
} from "@hype/contracts/two-step";

import { api } from "@/lib/api-client";
import { platform, setPlatform } from "@/lib/platform";
import {
	currentConfirm,
	openTwoStep,
	subscribeConfirm,
} from "@/lib/two-step-confirm";

interface Sent {
	body: unknown;
	key: string | null;
	path: string;
}

const site = platform();
let sent: Sent[] = [];
/** The paths still closed, with what asks. */
let closed: Map<string, ConfirmReason>;
/** Nothing is set up yet: every closed path says so first. */
let setupNeeded = false;
let unsubscribe: () => void = () => undefined;

const refusal = (reason: ConfirmReason, action: string) =>
	Response.json(
		{
			error: {
				code: TWO_STEP_CONFIRM_CODE,
				details: { action, methods: ["app", "recovery"], reason },
				message: "Confirm it's you",
			},
		},
		{ status: 403 }
	);

const setupRefusal = () =>
	Response.json(
		{ error: { code: TWO_STEP_SETUP_CODE, message: "Set it up first" } },
		{ status: 403 }
	);

/** Lets the refused requests reach the question. */
const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

/** Answers the open question; a yes opens every path it covers. */
const answer = (confirmed: boolean) => {
	const request = currentConfirm();
	if (confirmed && request) {
		for (const [path, reason] of closed) {
			if (reason !== "always" || request.details?.action?.endsWith(path)) {
				closed.delete(path);
			}
		}
	}
	request?.settle(confirmed);
};

beforeEach(() => {
	sent = [];
	closed = new Map();
	setupNeeded = false;
	setPlatform({
		...site,
		fetch: (path, init) => {
			sent.push({
				body: init?.body,
				key: new Headers(init?.headers).get(IDEMPOTENCY_HEADER),
				path,
			});
			const reason = closed.get(path);
			if (reason && setupNeeded) {
				return Promise.resolve(setupRefusal());
			}
			return Promise.resolve(
				reason
					? refusal(reason, `${init?.method} ${path}`)
					: Response.json({ ok: true })
			);
		},
	});
	unsubscribe = subscribeConfirm(() => undefined);
});

afterEach(async () => {
	unsubscribe();
	await settled();
	setPlatform(site);
});

describe("a request that needs a confirmation", () => {
	test("is sent again with the same key and body after a yes", async () => {
		closed.set("/api/admin/x", "critical");
		const result = api.post<{ ok: boolean }>("/api/admin/x", { a: 1 });
		await settled();
		expect(currentConfirm()?.details).toEqual({
			action: "POST /api/admin/x",
			methods: ["app", "recovery"],
			reason: "critical",
		});
		answer(true);
		expect(await result).toEqual({ ok: true });
		expect(sent).toHaveLength(2);
		expect(sent[0]?.key).toBeTruthy();
		expect(sent[1]).toEqual(sent[0] as Sent);
		expect(currentConfirm()).toBeNull();
	});

	test("fails with the refusal when the dialog is closed", async () => {
		closed.set("/api/admin/x", "critical");
		const result = api.post("/api/admin/x").catch((error) => error.code);
		await settled();
		answer(false);
		expect(await result).toBe(TWO_STEP_CONFIRM_CODE);
		expect(sent).toHaveLength(1);
	});

	test("is asked once more only once: a second refusal is an error", async () => {
		closed.set("/api/admin/x", "critical");
		const result = api.post("/api/admin/x").catch((error) => error.code);
		await settled();
		currentConfirm()?.settle(true);
		expect(await result).toBe(TWO_STEP_CONFIRM_CODE);
		expect(sent).toHaveLength(2);
	});

	test("fails at once in an app without the dialog", async () => {
		unsubscribe();
		closed.set("/api/admin/x", "critical");
		const code = await api.post("/api/admin/x").catch((error) => error.code);
		expect(code).toBe(TWO_STEP_CONFIRM_CODE);
		expect(currentConfirm()).toBeNull();
	});

	test("other errors never ask", async () => {
		setPlatform({
			...site,
			fetch: () =>
				Promise.resolve(
					Response.json(
						{ error: { code: "FORBIDDEN", message: "No" } },
						{ status: 403 }
					)
				),
		});
		const code = await api.post("/api/admin/x").catch((error) => error.code);
		expect(code).toBe("FORBIDDEN");
		expect(currentConfirm()).toBeNull();
	});
});

describe("several refused requests", () => {
	test("share one question", async () => {
		closed.set("/api/admin/a", "session");
		closed.set("/api/admin/b", "critical");
		const both = Promise.all([
			api.post("/api/admin/a"),
			api.post("/api/admin/b"),
		]);
		await settled();
		answer(true);
		expect(await both).toHaveLength(2);
		expect(currentConfirm()).toBeNull();
		expect(sent).toHaveLength(4);
	});

	test("an action that always asks gets its own question", async () => {
		closed.set("/api/admin/a", "critical");
		closed.set("/api/admin/role", "always");
		const both = Promise.all([
			api.post("/api/admin/a"),
			api.post("/api/admin/role"),
		]);
		await settled();
		answer(true);
		await settled();
		expect(currentConfirm()?.details).toMatchObject({
			action: "POST /api/admin/role",
			reason: "always",
		});
		answer(true);
		expect(await both).toHaveLength(2);
	});
});

describe("a request while nothing is set up", () => {
	/** The setup in the other tab; it opens the session too. */
	const finishSetup = () => {
		setupNeeded = false;
		for (const [path, reason] of closed) {
			if (reason !== "always") {
				closed.delete(path);
			}
		}
		currentConfirm()?.settle(true);
	};

	test("opens the setup and is sent again after it", async () => {
		setupNeeded = true;
		closed.set("/api/admin/x", "session");
		const result = api.post("/api/admin/x", { a: 1 });
		await settled();
		expect(currentConfirm()?.details).toBeNull();
		finishSetup();
		expect(await result).toEqual({ ok: true });
		expect(sent[1]).toEqual(sent[0] as Sent);
		expect(currentConfirm()).toBeNull();
	});

	test("an action that always asks still asks after the setup", async () => {
		setupNeeded = true;
		closed.set("/api/admin/role", "always");
		const result = api.post("/api/admin/role");
		await settled();
		finishSetup();
		await settled();
		expect(currentConfirm()?.details).toMatchObject({ reason: "always" });
		answer(true);
		expect(await result).toEqual({ ok: true });
		expect(sent).toHaveLength(3);
	});

	test("fails with the refusal when the setup is still missing", async () => {
		setupNeeded = true;
		closed.set("/api/admin/x", "session");
		const result = api.post("/api/admin/x").catch((error) => error.code);
		await settled();
		currentConfirm()?.settle(true);
		expect(await result).toBe(TWO_STEP_SETUP_CODE);
		expect(currentConfirm()).toBeNull();
	});
});

test("a page's own loading stays quiet until its button is pressed", async () => {
	closed.set("/api/admin/a", "session");
	const refused = await api.get("/api/admin/a").catch((error) => error);
	expect(refused).toMatchObject({ code: TWO_STEP_CONFIRM_CODE });
	expect(currentConfirm()).toBeNull();
	const pressed = openTwoStep(refused);
	expect(currentConfirm()).not.toBeNull();
	answer(true);
	expect(await pressed).toBe(true);
	expect(await api.get<{ ok: boolean }>("/api/admin/a")).toEqual({ ok: true });
});

test("private data on a page asks at once", async () => {
	closed.set("/api/admin/ip", "critical");
	const loading = api.get<{ ok: boolean }>("/api/admin/ip");
	await settled();
	answer(true);
	expect(await loading).toEqual({ ok: true });
});
