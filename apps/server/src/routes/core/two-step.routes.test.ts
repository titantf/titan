// /api/core/two-step through the real app (#484): setting up and removing
// methods, wrong and used codes, passkeys and recovery codes. Resets and the
// switch are in two-step-time.routes.test.ts, the code by email in
// two-step-email.routes.test.ts.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { TwoStepChanged } from "@hype/contracts/two-step";

import { clearTestDatabase, resetTestDatabase } from "../../testing/db";
import { sessionUserFactory } from "../../testing/session-users";
import { loadTestApp } from "../../testing/test-app";
import { createTestClient, errorCode } from "../../testing/test-client";
import { API, twoStepKit } from "./two-step-test-kit";

const ADDED_APP = /added an authenticator app/;

const { app, authEnv } = await loadTestApp();
const {
	IdempotencyRecordModel,
	mongoose,
	NotificationModel,
	ServerLogModel,
	SessionModel,
	TwoStepModel,
	TwoStepProofModel,
} = await import("@hype/db");
const {
	addSoftPasskey,
	appCode,
	confirmWithPasskey,
	SoftPasskey,
	setUpApp,
	switchRuleOff,
	switchRuleOn,
} = await import("../../testing/two-step");
const { removeApp } = await import("../../services/two-step/app");
const { removePasskey } = await import("../../services/two-step/passkeys");

const call = createTestClient(app, { origin: authEnv.origin });
const { adminOpen, confirm, signedInAgain, statusOf } = twoStepKit(
	call,
	authEnv
);
const makeUser = sessionUserFactory(authEnv, {
	steamIdBase: 76_561_198_484_500_000n,
});
const MINUTE = 60_000;

beforeAll(async () => {
	await resetTestDatabase();
	await Promise.all(
		[TwoStepModel, TwoStepProofModel, SessionModel].map((m) => m.init())
	);
	await switchRuleOn();
}, 60_000);

afterAll(async () => {
	await switchRuleOff();
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

describe("setting up", () => {
	test("the first method needs a fresh Steam sign-in", async () => {
		const mod = await makeUser("mod");
		await SessionModel.updateMany(
			{ userId: mod.id },
			{ $set: { createdAt: new Date(Date.now() - 20 * MINUTE) } }
		);
		const res = await call("POST", `${API}/app/start`, { user: mod });
		expect(res.status).toBe(403);
		expect(await errorCode(res)).toBe("REAUTH_REQUIRED");
		expect((await statusOf(mod)).freshSignIn).toBe(false);
	});

	test("an authenticator app: key, first code, recovery codes", async () => {
		const owner = await makeUser("root");
		const mod = await makeUser("mod");
		const wrong = await call("POST", `${API}/app/verify`, {
			body: { code: "000000" },
			user: mod,
		});
		expect(await errorCode(wrong)).toBe("SETUP_EXPIRED");

		const { recoveryCodes } = await setUpApp(call, mod);
		expect(new Set(recoveryCodes).size).toBe(10);
		const status = await statusOf(mod);
		expect(status).toMatchObject({
			passkeys: [],
			recovery: { left: 10, total: 10 },
			role: "mod",
			state: "ok",
		});
		expect(status.app).not.toBeNull();

		// Nothing readable is stored.
		const stored = JSON.stringify(
			await TwoStepModel.findOne({ userId: mod.id }).lean()
		);
		expect(recoveryCodes.some((code) => stored.includes(code))).toBe(false);

		// The staff log and the person both hear about it.
		expect(
			await ServerLogModel.exists({
				message: ADDED_APP,
			})
		).not.toBeNull();
		expect(
			await NotificationModel.exists({
				recipientId: mod.id,
				type: "security.two_step",
			})
		).not.toBeNull();
		// The owners too: this account has no email, so only Steam vouched.
		expect(
			await NotificationModel.exists({
				recipientId: owner.id,
				type: "security.two_step",
			})
		).not.toBeNull();
	});

	test("a passkey: made, used, bound to its account and to one prompt", async () => {
		const admin = await makeUser("admin");
		const passkey = new SoftPasskey(authEnv.origin);
		const added = await addSoftPasskey(call, admin, passkey, "  My   laptop ");
		expect(added.recoveryCodes).toHaveLength(10);
		expect(added.status.passkeys.map((key) => key.name)).toEqual(["My laptop"]);

		const phone = await signedInAgain(admin);
		expect(await adminOpen(phone)).toBe(false);
		const checked = await confirmWithPasskey(call, phone, passkey);
		expect(checked.status).toBe(200);
		expect(await adminOpen(phone)).toBe(true);

		// An answer to an older prompt is worth nothing.
		const stale = await call("POST", `${API}/confirm`, {
			body: { kind: "passkey", response: passkey.get({ challenge: "b2xk" }) },
			user: phone,
		});
		expect(await errorCode(stale)).toBe("WRONG_CODE");
		// Neither is a passkey the account does not have.
		const foreign = await confirmWithPasskey(
			call,
			phone,
			new SoftPasskey(authEnv.origin)
		);
		expect(await errorCode(foreign)).toBe("WRONG_CODE");
		// Nor one made for another site.
		const elsewhere = new SoftPasskey("https://titan.example");
		await expect(addSoftPasskey(call, admin, elsewhere)).rejects.toThrow(
			"WRONG_CODE"
		);

		// One passkey belongs to one account.
		const other = await makeUser("mod");
		await expect(addSoftPasskey(call, other, passkey)).rejects.toThrow(
			"PASSKEY_TAKEN"
		);
	});

	test("removing the last method always asks and closes staff tools", async () => {
		const admin = await makeUser("admin");
		const { recoveryCodes } = await setUpApp(call, admin);
		const passkey = new SoftPasskey(authEnv.origin);
		const { recoveryCodes: again, status } = await addSoftPasskey(
			call,
			admin,
			passkey
		);
		expect(again).toBeNull();

		// One of two: the check from the setup is enough.
		const one = await call(
			"DELETE",
			`${API}/passkeys/${status.passkeys[0]?.id}`,
			{ user: admin }
		);
		expect(one.status).toBe(200);
		expect(await adminOpen(admin)).toBe(true);

		const last = await call("DELETE", `${API}/app`, { user: admin });
		expect(last.status).toBe(403);
		expect(await errorCode(last)).toBe("TWO_STEP_REQUIRED");
		await confirm(
			admin,
			"recovery",
			recoveryCodes[0] ?? "",
			`DELETE ${API}/app`
		);
		const gone = await call("DELETE", `${API}/app`, { user: admin });
		expect(gone.status).toBe(200);
		expect(((await gone.json()) as TwoStepChanged).status).toMatchObject({
			app: null,
			recovery: null,
			state: "setup",
		});
		expect(await adminOpen(admin)).toBe(false);
		// They add a new one themselves and are in again.
		await setUpApp(call, admin);
		expect(await adminOpen(admin)).toBe(true);
	});

	test("two removals at the same time leave one method", async () => {
		const admin = await makeUser("admin");
		await setUpApp(call, admin);
		const { status } = await addSoftPasskey(
			call,
			admin,
			new SoftPasskey(authEnv.origin)
		);
		const id = status.passkeys[0]?.id ?? "";
		// Both read the account while it had two methods.
		const [appGone, passkeyName] = await Promise.all([
			removeApp(admin.id, { last: false }),
			removePasskey(admin.id, id, { last: false }),
		]);
		expect([appGone, passkeyName !== null].filter(Boolean)).toHaveLength(1);
		const after = await statusOf(admin);
		expect((after.app ? 1 : 0) + after.passkeys.length).toBe(1);
	});
});

describe("codes", () => {
	test("a used code never works twice", async () => {
		const mod = await makeUser("mod");
		const { recoveryCodes, secret } = await setUpApp(call, mod);
		// The code that finished the setup counts as used.
		const code = appCode(secret, 1);
		expect((await confirm(mod, "app", code)).status).toBe(200);
		expect(await errorCode(await confirm(mod, "app", code))).toBe("WRONG_CODE");

		const typed = (recoveryCodes[0] ?? "").toLowerCase().replace("-", " ");
		const used = await confirm(mod, "recovery", typed);
		expect(((await used.json()) as { recoveryLeft: number }).recoveryLeft).toBe(
			9
		);
		expect(await errorCode(await confirm(mod, "recovery", typed))).toBe(
			"WRONG_CODE"
		);

		const fresh = await call("POST", `${API}/recovery-codes`, { user: mod });
		const { recoveryCodes: next } = (await fresh.json()) as TwoStepChanged;
		expect(next).toHaveLength(10);
		expect(
			await errorCode(await confirm(mod, "recovery", recoveryCodes[1] ?? ""))
		).toBe("WRONG_CODE");
		expect((await confirm(mod, "recovery", next?.[0] ?? "")).status).toBe(200);
	});

	test("a repeated request never gets the codes again", async () => {
		const mod = await makeUser("mod");
		await setUpApp(call, mod);
		const key = crypto.randomUUID();
		const make = () =>
			call("POST", `${API}/recovery-codes`, { key, user: mod });
		const first = await make();
		expect(first.status).toBe(200);
		const { recoveryCodes } = (await first.json()) as TwoStepChanged;
		const again = await make();
		expect(again.status).toBe(409);
		expect(await errorCode(again)).toBe("IDEMPOTENT_REPLAY_UNAVAILABLE");
		const stored = JSON.stringify(
			await IdempotencyRecordModel.find({ key }).lean()
		);
		expect(recoveryCodes?.some((code) => stored.includes(code))).toBe(false);
		// The first set still works: nothing ran twice.
		expect(
			(await confirm(mod, "recovery", recoveryCodes?.[0] ?? "")).status
		).toBe(200);
	});

	test("five wrong codes pause the codes, a passkey still works", async () => {
		const admin = await makeUser("admin");
		const { recoveryCodes } = await setUpApp(call, admin);
		const passkey = new SoftPasskey(authEnv.origin);
		await addSoftPasskey(call, admin, passkey);
		// Sent at the same moment: every one of them is counted.
		const tries = await Promise.all(
			Array.from({ length: 8 }, () =>
				confirm(admin, "recovery", "AAAAA-AAAAA").then(errorCode)
			)
		);
		expect(tries.filter((code) => code === "WRONG_CODE")).toHaveLength(5);
		expect(tries.filter((code) => code === "TWO_STEP_LOCKED")).toHaveLength(3);
		// A right code does not help while they are paused.
		const right = await confirm(admin, "recovery", recoveryCodes[0] ?? "");
		expect(right.status).toBe(429);
		expect(await errorCode(right)).toBe("TWO_STEP_LOCKED");

		expect((await confirmWithPasskey(call, admin, passkey)).status).toBe(200);
		expect(
			(await confirm(admin, "recovery", recoveryCodes[0] ?? "")).status
		).toBe(200);

		// A pause that ran out starts a new count.
		await TwoStepModel.updateOne(
			{ userId: admin.id },
			{ $set: { failures: 5, lockedUntil: new Date(Date.now() - 1000) } }
		);
		expect(
			await errorCode(await confirm(admin, "recovery", "AAAAA-AAAAA"))
		).toBe("WRONG_CODE");
		const row = await TwoStepModel.findOne({ userId: admin.id }).lean();
		expect(row).toMatchObject({ failures: 1, lockedUntil: null });
	});

	test("paused codes say how long is left, not the whole pause", async () => {
		const admin = await makeUser("admin");
		await setUpApp(call, admin);
		const refusal = async (left: number) => {
			await TwoStepModel.updateOne(
				{ userId: admin.id },
				{ $set: { failures: 5, lockedUntil: new Date(Date.now() + left) } }
			);
			const res = await confirm(admin, "recovery", "AAAAA-AAAAA");
			expect(res.status).toBe(429);
			const body = (await res.json()) as { error: { message: string } };
			return body.error.message;
		};
		expect(await refusal(2.5 * MINUTE)).toContain("Try again in 3 minutes,");
		expect(await refusal(0.5 * MINUTE)).toContain("Try again in 1 minute,");
	});
});
