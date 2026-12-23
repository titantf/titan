// Two-step sign-in over time (#484): new staff, an owner's reset of somebody
// else, the reset on the server and switching the rule on and off.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import { clearTestDatabase, resetTestDatabase } from "../../testing/db";
import {
	type SessionUser,
	sessionUserFactory,
} from "../../testing/session-users";
import { loadTestApp } from "../../testing/test-app";
import { createTestClient, errorCode } from "../../testing/test-client";
import { API, twoStepKit } from "./two-step-test-kit";

const { app, authEnv } = await loadTestApp();
const {
	mongoose,
	NotificationModel,
	RoleGrantModel,
	SessionModel,
	TwoStepModel,
	TwoStepProofModel,
	UserModel,
} = await import("@hype/db");
const { setUpApp, switchRuleOff, switchRuleOn } = await import(
	"../../testing/two-step"
);
const { syncRoleGrant } = await import("../../services/core/roles");
const { resetOnServer, rolloutStatus, switchOff, switchOn } = await import(
	"../../services/two-step/rollout"
);

const call = createTestClient(app, { origin: authEnv.origin });
const { adminOpen, confirmed, reset, signedInAgain, startSetup, statusOf } =
	twoStepKit(call, authEnv);
const makeUser = sessionUserFactory(authEnv, {
	steamIdBase: 76_561_198_484_700_000n,
});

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

describe("a first method", () => {
	test("an owner with nothing set up does it alone, whenever they come", async () => {
		const owner = await makeUser("root");
		expect(await statusOf(owner)).toMatchObject({
			email: null,
			freshSignIn: true,
			state: "setup",
		});
		expect(await adminOpen(owner)).toBe(false);
		await setUpApp(call, owner);
		expect(await adminOpen(owner)).toBe(true);
	});

	test("a new role needs a Steam sign-in made after it", async () => {
		const owner = await makeUser("root");
		const { recoveryCodes } = await setUpApp(call, owner);
		const player = await makeUser("user");
		const promoted = await confirmed(owner, recoveryCodes[0] ?? "", () =>
			call("PUT", `/api/admin/staff/${player.id}`, {
				body: { nickname: "suite", role: "mod" },
				user: owner,
			})
		);
		expect(promoted.status).toBe(200);
		// The session from before the role, had it survived, counts for nothing.
		const back = await signedInAgain(player);
		await SessionModel.updateMany(
			{ userId: player.id },
			{ $set: { createdAt: new Date(Date.now() - 60_000) } }
		);
		expect((await statusOf(back)).freshSignIn).toBe(false);
		expect(await errorCode(await startSetup(back))).toBe("REAUTH_REQUIRED");

		const after = await signedInAgain(player);
		expect(await statusOf(after)).toMatchObject({
			freshSignIn: true,
			state: "setup",
		});
		await setUpApp(call, after);
		expect(await adminOpen(after)).toBe(true);
		const row = await TwoStepModel.findOne({ userId: player.id }).lean();
		expect(row?.setupSignInAfter).toBeNull();
	});

	test("without another owner the rest of the staff hears about it", async () => {
		await UserModel.updateMany({ role: "root" }, { $set: { role: "user" } });
		const owner = await makeUser("root");
		const admin = await makeUser("admin");
		await setUpApp(call, owner);
		expect(
			await NotificationModel.exists({
				recipientId: admin.id,
				type: "security.two_step",
			})
		).not.toBeNull();
	});
});

describe("lost device", () => {
	test("an owner resets somebody else, who is signed out everywhere", async () => {
		const owner = await makeUser("root");
		const { recoveryCodes } = await setUpApp(call, owner);
		const mod = await makeUser("mod");
		await setUpApp(call, mod);

		const done = await confirmed(owner, recoveryCodes[0] ?? "", () =>
			reset(owner, mod)
		);
		expect(done.status).toBe(200);
		expect(await done.json()).toEqual({ ok: true, sessions: 1 });

		expect((await call("GET", API, { user: mod })).status).toBe(401);
		const back = await signedInAgain(mod);
		expect(await statusOf(back)).toMatchObject({
			app: null,
			recovery: null,
			state: "setup",
		});
	});

	test("nothing to reset on an account without a method", async () => {
		const owner = await makeUser("root");
		const { recoveryCodes } = await setUpApp(call, owner);
		const mod = await makeUser("mod");
		const res = await confirmed(owner, recoveryCodes[0] ?? "", () =>
			reset(owner, mod)
		);
		expect(res.status).toBe(409);
		expect(await errorCode(res)).toBe("NO_METHOD");
		expect((await call("GET", API, { user: mod })).status).toBe(200);
	});

	test("not themselves, not another owner, not an admin's job", async () => {
		const owner = await makeUser("root");
		const { recoveryCodes } = await setUpApp(call, owner);
		const other = await makeUser("root");
		const attempt = async (target: SessionUser, code: string) =>
			await errorCode(await confirmed(owner, code, () => reset(owner, target)));
		expect(await attempt(owner, recoveryCodes[0] ?? "")).toBe(
			"CANNOT_MODIFY_SELF"
		);
		expect(await attempt(other, recoveryCodes[1] ?? "")).toBe(
			"OWNER_RESET_ON_SERVER"
		);
		const admin = await makeUser("admin");
		await setUpApp(call, admin);
		expect(await errorCode(await reset(admin, other))).toBe("FORBIDDEN");
	});

	test("an owner who just stepped down is still reset on the server", async () => {
		const owner = await makeUser("root");
		const { recoveryCodes } = await setUpApp(call, owner);
		const other = await makeUser("root");
		await setUpApp(call, other);
		const down = await confirmed(owner, recoveryCodes[0] ?? "", () =>
			call("PUT", `/api/admin/staff/${other.id}`, {
				body: { nickname: "suite", role: "admin" },
				user: owner,
			})
		);
		expect(down.status).toBe(200);
		const early = await confirmed(owner, recoveryCodes[1] ?? "", () =>
			reset(owner, other)
		);
		expect(await errorCode(early)).toBe("OWNER_RESET_ON_SERVER");

		// Eight days later it is a staff member like any other.
		await TwoStepModel.updateOne(
			{ userId: other.id },
			{ $set: { ownerSteppedDownAt: new Date(Date.now() - 8 * 86_400_000) } }
		);
		const later = await confirmed(owner, recoveryCodes[2] ?? "", () =>
			reset(owner, other)
		);
		expect(later.status).toBe(200);
	});

	test("an owner role that ended by its date is still reset on the server", async () => {
		const owner = await makeUser("root");
		const { recoveryCodes } = await setUpApp(call, owner);
		const other = await makeUser("root");
		await setUpApp(call, other);
		const save = (body: Record<string, string>) =>
			call("PUT", `/api/admin/staff/${other.id}`, {
				body: { nickname: "suite", ...body },
				user: owner,
			});
		const expiresAt = new Date(Date.now() + 60_000).toISOString();
		const ending = await confirmed(owner, recoveryCodes[0] ?? "", () =>
			save({ expiresAt, role: "root" })
		);
		expect(ending.status).toBe(200);
		await syncRoleGrant(other.steamId, new Date(Date.now() + 120_000));
		const ended = await UserModel.findById(other.id).lean();
		expect(ended?.role).toBe("user");

		const again = await confirmed(owner, recoveryCodes[1] ?? "", () =>
			save({ role: "admin" })
		);
		expect(again.status).toBe(200);
		const early = await confirmed(owner, recoveryCodes[2] ?? "", () =>
			reset(owner, other)
		);
		expect(await errorCode(early)).toBe("OWNER_RESET_ON_SERVER");
	});

	test("an own id in capital letters is still their own", async () => {
		const owner = await makeUser("root");
		const { recoveryCodes } = await setUpApp(call, owner);
		const path = `/api/admin/staff/${owner.id.toUpperCase()}`;
		const change = await confirmed(owner, recoveryCodes[0] ?? "", () =>
			call("PUT", path, {
				body: { nickname: "suite", role: "mod" },
				user: owner,
			})
		);
		expect(await errorCode(change)).toBe("CANNOT_MODIFY_SELF");
		const removal = await confirmed(owner, recoveryCodes[1] ?? "", () =>
			call("DELETE", path, { body: { reason: "suite" }, user: owner })
		);
		expect(await errorCode(removal)).toBe("CANNOT_MODIFY_SELF");
		expect(await adminOpen(owner)).toBe(true);
	});

	test("the server script brings the only owner back in", async () => {
		const owner = await makeUser("root");
		await setUpApp(call, owner);
		await expect(resetOnServer("123", "lost phone")).rejects.toThrow(
			"SteamID64"
		);
		const { sessions } = await resetOnServer(owner.steamId, "lost phone");
		expect(sessions).toBe(1);
		expect((await call("GET", API, { user: owner })).status).toBe(401);

		// Signs in with Steam again and sets up a new one: in.
		const back = await signedInAgain(owner);
		expect(await adminOpen(back)).toBe(false);
		await setUpApp(call, back);
		expect(await adminOpen(back)).toBe(true);
	});
});

describe("switching it on", () => {
	test("at once, one message each, daily work goes on after the setup", async () => {
		await switchRuleOff();
		const [mod, admin] = [await makeUser("mod"), await makeUser("admin")];
		await setUpApp(call, admin);
		expect(await adminOpen(mod)).toBe(true);

		const { told } = await switchOn();
		expect(told).toBeGreaterThan(0);
		await expect(switchOn()).rejects.toThrow("on already");
		const heard = (user: SessionUser) =>
			NotificationModel.exists({
				"payload.href": "/two-step",
				recipientId: user.id,
				type: "security.two_step",
			});
		expect(await heard(mod)).not.toBeNull();
		expect(await heard(admin)).toBeNull();
		expect(await adminOpen(mod)).toBe(false);
		expect(await adminOpen(admin)).toBe(true);
		await setUpApp(call, mod);
		expect(await adminOpen(mod)).toBe(true);

		// The status warns about an owner role with an end date.
		const before = (await rolloutStatus()).ownersEnding;
		const owner = await makeUser("root");
		await RoleGrantModel.collection.insertOne({
			expiresAt: new Date(Date.now() + 86_400_000),
			flags: "z",
			steamId: owner.steamId,
		});
		expect((await rolloutStatus()).ownersEnding).toBe(before + 1);

		expect(await switchOff()).toBe(true);
		expect(await switchOff()).toBe(false);
		expect(await adminOpen(await makeUser("mod"))).toBe(true);
	});
});
