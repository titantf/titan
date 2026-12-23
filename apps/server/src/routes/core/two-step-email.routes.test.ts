// The code by email a first second step needs (#484): who is asked for it, the
// mail, wrong, old and used codes, and the way round a lost mailbox.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { TwoStepStatus } from "@hype/contracts/two-step";

import { clearTestDatabase, resetTestDatabase } from "../../testing/db";
import {
	type SessionUser,
	sessionUserFactory,
} from "../../testing/session-users";
import { loadTestApp } from "../../testing/test-app";
import { createTestClient, errorCode } from "../../testing/test-client";
import { API, twoStepKit } from "./two-step-test-kit";

const { app, authEnv } = await loadTestApp({
	EMAIL_FROM: "Titan <hello@example.test>",
	USESEND_API_KEY: "two-step-suite-key",
	USESEND_URL: "https://send.example.test/",
});
const {
	EmailAddressModel,
	EmailOutboxModel,
	mongoose,
	SessionModel,
	TwoStepModel,
	TwoStepProofModel,
} = await import("@hype/db");
const { setUpApp, switchRuleOff, switchRuleOn } = await import(
	"../../testing/two-step"
);
const { resetOnServer } = await import("../../services/two-step/rollout");

const call = createTestClient(app, { origin: authEnv.origin });
const { adminOpen, signedInAgain, startSetup, statusOf } = twoStepKit(
	call,
	authEnv
);
const makeUser = sessionUserFactory(authEnv, {
	steamIdBase: 76_561_198_484_900_000n,
});
const MINUTE = 60_000;
const ago = (minutes: number) => new Date(Date.now() - minutes * MINUTE);

beforeAll(async () => {
	await resetTestDatabase();
	await Promise.all(
		[TwoStepModel, TwoStepProofModel, SessionModel, EmailOutboxModel].map((m) =>
			m.init()
		)
	);
	await switchRuleOn();
}, 60_000);

afterAll(async () => {
	await switchRuleOff();
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

/** A staff account with a confirmed email. */
async function makeStaff(role: string): Promise<SessionUser> {
	const address = `${crypto.randomUUID()}@example.test`;
	const user = await makeUser(role, { profile: { contactEmail: address } });
	await EmailAddressModel.create({
		address,
		userId: user.id,
		verifiedAt: new Date(),
	});
	return user;
}

const send = (user: SessionUser) =>
	call("POST", `${API}/setup-email`, { user });
const pass = (user: SessionUser, code: string) =>
	call("POST", `${API}/setup-email/confirm`, { body: { code }, user });

/** The code of the newest mail to this account. */
async function mailedCode(user: SessionUser): Promise<string> {
	const row = await EmailOutboxModel.findOne({
		kind: "two-step-setup",
		userId: user.id,
	})
		.sort({ _id: -1 })
		.lean<{ data: { code: string } }>();
	return row?.data.code ?? "";
}

describe("the code by email", () => {
	test("an owner with a confirmed email needs it for the first method", async () => {
		const owner = await makeStaff("root");
		const before = await statusOf(owner);
		expect(before.email).toMatchObject({ canSendAt: null, state: "needed" });
		expect(before.email?.address).toEndWith("•••@example.test");
		expect(await errorCode(await startSetup(owner))).toBe(
			"TWO_STEP_EMAIL_NEEDED"
		);

		const sent = await send(owner);
		expect(sent.status).toBe(200);
		const { email } = (await sent.json()) as TwoStepStatus;
		expect(email?.state).toBe("sent");
		expect(email?.canSendAt).not.toBeNull();
		// Sending alone opens nothing.
		expect(await errorCode(await startSetup(owner))).toBe(
			"TWO_STEP_EMAIL_NEEDED"
		);

		const code = await mailedCode(owner);
		const stored = JSON.stringify(
			await TwoStepModel.findOne({ userId: owner.id }).lean()
		);
		expect(stored).not.toContain(code);
		const passed = await pass(owner, code.toLowerCase().replace("-", " "));
		expect(passed.status).toBe(200);
		expect(((await passed.json()) as TwoStepStatus).email?.state).toBe("done");

		// Reading the mail took a while: the Steam sign-in is older by now.
		await SessionModel.updateMany(
			{ userId: owner.id },
			{ $set: { createdAt: ago(20) } }
		);
		await setUpApp(call, owner);
		expect(await adminOpen(owner)).toBe(true);
		expect((await statusOf(owner)).email).toBeNull();
	});

	test("wrong, used, old and somebody else's codes open nothing", async () => {
		const mod = await makeStaff("mod");
		await send(mod);
		const code = await mailedCode(mod);
		expect(await errorCode(await pass(mod, "AAAAA-AAAAA"))).toBe("WRONG_CODE");

		// Another session of the same account, and another account.
		const laptop = await signedInAgain(mod);
		expect(await errorCode(await pass(laptop, code))).toBe("WRONG_CODE");
		expect((await statusOf(laptop)).email?.state).toBe("needed");
		const other = await makeStaff("mod");
		await send(other);
		expect(await errorCode(await pass(other, code))).toBe("WRONG_CODE");

		await TwoStepModel.updateOne(
			{ userId: mod.id },
			{ $set: { "setupEmail.expiresAt": ago(1) } }
		);
		expect(await errorCode(await pass(mod, code))).toBe("WRONG_CODE");
		expect((await statusOf(mod)).email?.state).toBe("needed");

		const theirs = await mailedCode(other);
		// Sent twice at the same moment: it counts once.
		const both = await Promise.all([pass(other, theirs), pass(other, theirs)]);
		expect(both.map((res) => res.status).sort()).toEqual([200, 400]);
		// What it opened does not last.
		await TwoStepModel.updateOne(
			{ userId: other.id },
			{ $set: { "setupEmail.passedUntil": ago(1) } }
		);
		expect(await errorCode(await startSetup(other))).toBe(
			"TWO_STEP_EMAIL_NEEDED"
		);
	});

	test("one mail in two minutes, the new code replaces the old one", async () => {
		const mod = await makeStaff("mod");
		const [one, two] = await Promise.all([send(mod), send(mod)]);
		expect([one?.status, two?.status].sort()).toEqual([200, 429]);
		const first = await mailedCode(mod);
		await TwoStepModel.updateOne(
			{ userId: mod.id },
			{ $set: { "setupEmail.sentAt": ago(3) } }
		);
		expect((await send(mod)).status).toBe(200);
		expect(await errorCode(await pass(mod, first))).toBe("WRONG_CODE");
		expect((await pass(mod, await mailedCode(mod))).status).toBe(200);
	});

	test("asking for it needs a new Steam sign-in", async () => {
		const mod = await makeStaff("mod");
		await SessionModel.updateMany(
			{ userId: mod.id },
			{ $set: { createdAt: ago(20) } }
		);
		expect(await errorCode(await send(mod))).toBe("REAUTH_REQUIRED");
		expect(await mailedCode(mod)).toBe("");
	});

	test("players and accounts without a confirmed email are not asked", async () => {
		expect(await errorCode(await send(await makeUser("user")))).toBe(
			"FORBIDDEN"
		);
		const mod = await makeUser("mod", {
			profile: { contactEmail: "not-confirmed@example.test" },
		});
		expect((await statusOf(mod)).email).toBeNull();
		expect(await errorCode(await send(mod))).toBe("NO_EMAIL_NEEDED");
		expect((await startSetup(mod)).status).toBe(200);
	});

	test("the server script lets an owner in who lost the mailbox too", async () => {
		const owner = await makeStaff("root");
		await resetOnServer(owner.steamId, "lost phone and mailbox");
		const back = await signedInAgain(owner);
		expect((await statusOf(back)).email).toBeNull();
		await setUpApp(call, back);
		expect(await adminOpen(back)).toBe(true);
	});
});
