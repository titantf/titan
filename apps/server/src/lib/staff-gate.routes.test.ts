// The staff door through the real app (#484, ./staff-gate.ts): what a staff
// session reaches before the rule is on, without a second step, before and
// after the check; what asks again and what stays quiet; staff tools outside
// the admin area; and that players and automated jobs never meet it.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import type { ConfirmDetails } from "@hype/contracts/two-step";

import { clearTestDatabase, resetTestDatabase } from "../testing/db";
import {
	mintSessionCookie,
	sessionUserFactory,
} from "../testing/session-users";
import { loadTestApp } from "../testing/test-app";
import { createTestClient } from "../testing/test-client";

const JOBS_KEY = "two-step-suite-jobs-key-0123456789abcdef";
const { app, authEnv } = await loadTestApp({ JOBS_SECRET: JOBS_KEY });
const { FEATURE_FLAG_KEYS, FEATURE_FLAGS } = await import(
	"@hype/contracts/flag-registry"
);
const {
	ForumThreadModel,
	mongoose,
	PatchModel,
	SessionModel,
	TwoStepModel,
	TwoStepProofModel,
	UserModel,
} = await import("@hype/db");
const { appCode, setUpApp, switchRuleOff, switchRuleOn } = await import(
	"../testing/two-step"
);

const call = createTestClient(app, { origin: authEnv.origin });
const makeUser = sessionUserFactory(authEnv, {
	steamIdBase: 76_561_198_484_000_000n,
});
const MINUTE = 60_000;
const [FLAG] = FEATURE_FLAG_KEYS;
if (!FLAG) {
	throw new Error("No feature flag to switch");
}
const FLAG_DEFAULT = FEATURE_FLAGS[FLAG].default;

type Person = Awaited<ReturnType<typeof makeUser>>;

beforeAll(async () => {
	await resetTestDatabase();
	await Promise.all(
		[TwoStepModel, TwoStepProofModel, SessionModel].map((m) => m.init())
	);
}, 60_000);

beforeEach(switchRuleOff);

afterAll(async () => {
	await switchRuleOff();
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

/** `200`, or `403 CODE` with the reason of a check. */
async function outcome(pending: Promise<Response>): Promise<string> {
	const res = await pending;
	if (res.ok) {
		return String(res.status);
	}
	const body = (await res.json()) as {
		error: { code: string; details?: Partial<ConfirmDetails> };
	};
	const reason = body.error.details?.reason;
	return [res.status, body.error.code, reason].filter(Boolean).join(" ");
}

const readTeam = (user: Person) => call("GET", "/api/admin/staff", { user });
/** Critical: a site-wide switch, set to what it is already. */
const setFlag = (user: Person) =>
	call("PUT", `/api/admin/flags/${FLAG}`, {
		body: { enabled: FLAG_DEFAULT },
		user,
	});
const setRole = (user: Person, target: Person, role = "mod") =>
	call("PUT", `/api/admin/staff/${target.id}`, {
		body: { nickname: "suite", role },
		user,
	});
const preview = (user: Person) =>
	call("POST", "/api/admin/preview", { body: { markdown: "hello" }, user });
/** On a ticket that does not exist: only the door is tested here. */
const bulkTickets = (user: Person, body: Record<string, unknown>) =>
	call("POST", "/api/support/admin/tickets/bulk", {
		body: { numbers: [999_999], ...body },
		user,
	});
const confirm = (user: Person, code: string, action: string | null = null) =>
	call("POST", "/api/core/two-step/confirm", {
		body: { action, code, kind: "recovery" },
		user,
	});
const me = async (user: Person) =>
	(await (await call("GET", "/api/core/me", { user })).json()) as {
		twoStep?: { enforceAt: string | null; role: string; state: string };
		user: { role?: string | null };
	};

/** The same person on another device. */
const otherDevice = async (user: Person): Promise<Person> => ({
	...user,
	cookie: await mintSessionCookie(authEnv, user.id),
});

const ageProof = (user: Person, minutes: number) =>
	TwoStepProofModel.updateMany(
		{ userId: user.id },
		{ $set: { confirmedAt: new Date(Date.now() - minutes * MINUTE) } }
	);

describe("who gets in", () => {
	test("nothing is asked while the rule is off", async () => {
		const [owner, player] = [await makeUser("root"), await makeUser("user")];
		expect(await outcome(readTeam(owner))).toBe("200");
		expect(await outcome(setFlag(owner))).toBe("200");
		expect(await outcome(setRole(owner, player))).toBe("200");
		expect((await me(owner)).twoStep).toMatchObject({
			enforceAt: null,
			state: "ok",
		});
	});

	test("new staff set it up before the first admin route", async () => {
		const mod = await makeUser("mod");
		await switchRuleOn();
		expect(await outcome(readTeam(mod))).toBe("403 TWO_STEP_SETUP");
		expect(await outcome(preview(mod))).toBe("403 TWO_STEP_SETUP");
		const view = await me(mod);
		expect(view.user.role).toBe("user");
		expect(view.twoStep).toMatchObject({ role: "mod", state: "setup" });
		// The site itself stays open.
		expect(
			await outcome(call("GET", "/api/core/notifications", { user: mod }))
		).toBe("200");

		await setUpApp(call, mod);
		expect(await outcome(readTeam(mod))).toBe("200");
		expect((await me(mod)).user.role).toBe("mod");
	});

	test("an owner with nothing set up meets the setup, not a locked door", async () => {
		const owner = await makeUser("root");
		await switchRuleOn();
		expect(await outcome(readTeam(owner))).toBe("403 TWO_STEP_SETUP");
		expect(await outcome(setFlag(owner))).toBe("403 TWO_STEP_SETUP");
		expect(
			await outcome(call("GET", "/api/core/two-step", { user: owner }))
		).toBe("200");
		await setUpApp(call, owner);
		expect(await outcome(readTeam(owner))).toBe("200");
	});

	test("a role too low is refused as before, with or without the gate", async () => {
		const mod = await makeUser("mod");
		await switchRuleOn();
		expect(await outcome(setFlag(mod))).toBe("403 FORBIDDEN");
		await setUpApp(call, mod);
		expect(await outcome(setFlag(mod))).toBe("403 FORBIDDEN");
	});

	test("each device is asked itself", async () => {
		const admin = await makeUser("admin");
		await switchRuleOn();
		const { recoveryCodes, secret } = await setUpApp(call, admin);
		const phone = await otherDevice(admin);
		const refused = await readTeam(phone);
		expect(refused.status).toBe(403);
		expect(
			((await refused.json()) as { error: { details: ConfirmDetails } }).error
				.details
		).toEqual({
			action: null,
			methods: ["app", "recovery"],
			reason: "session",
		});
		const checked = await call("POST", "/api/core/two-step/confirm", {
			body: { code: appCode(secret, 1), kind: "app" },
			user: phone,
		});
		expect(checked.status).toBe(200);
		expect(await outcome(readTeam(phone))).toBe("200");

		const laptop = await otherDevice(admin);
		expect(await outcome(confirm(laptop, recoveryCodes[0] ?? ""))).toBe("200");
		expect(await outcome(readTeam(laptop))).toBe("200");
	});

	test("a check that has run out closes the session again", async () => {
		const admin = await makeUser("admin");
		await switchRuleOn();
		await setUpApp(call, admin);
		await TwoStepProofModel.updateMany(
			{ userId: admin.id },
			{ $set: { expiresAt: new Date(Date.now() - 1000) } }
		);
		expect(await outcome(readTeam(admin))).toBe(
			"403 TWO_STEP_REQUIRED session"
		);
	});
});

describe("what asks again", () => {
	test("critical actions ask, then stay quiet for 30 minutes", async () => {
		const admin = await makeUser("admin");
		await switchRuleOn();
		const { recoveryCodes } = await setUpApp(call, admin);
		// Setting it up was a check.
		expect(await outcome(setFlag(admin))).toBe("200");
		await ageProof(admin, 29);
		expect(await outcome(setFlag(admin))).toBe("200");
		await ageProof(admin, 31);
		expect(await outcome(setFlag(admin))).toBe(
			"403 TWO_STEP_REQUIRED critical"
		);
		// Reads and daily work never ask.
		expect(await outcome(readTeam(admin))).toBe("200");
		expect(await outcome(preview(admin))).toBe("200");
		expect(await outcome(confirm(admin, recoveryCodes[0] ?? ""))).toBe("200");
		expect(await outcome(setFlag(admin))).toBe("200");
		expect(await outcome(setFlag(admin))).toBe("200");
	});

	test("deleting tickets in bulk asks, the other bulk actions do not", async () => {
		const admin = await makeUser("admin");
		await switchRuleOn();
		const { recoveryCodes } = await setUpApp(call, admin);
		await ageProof(admin, 31);
		expect(await outcome(bulkTickets(admin, { action: "close" }))).toBe("200");
		expect(await outcome(bulkTickets(admin, { action: "delete" }))).toBe(
			"403 TWO_STEP_REQUIRED critical"
		);
		expect(await outcome(confirm(admin, recoveryCodes[0] ?? ""))).toBe("200");
		expect(await outcome(bulkTickets(admin, { action: "delete" }))).toBe("200");
	});

	test("a role change asks every time, for exactly that person and role", async () => {
		const owner = await makeUser("root");
		const [first, second] = [await makeUser("user"), await makeUser("user")];
		await switchRuleOn();
		const { recoveryCodes } = await setUpApp(call, owner);
		const [one = "", two = "", three = ""] = recoveryCodes;

		// Just checked, and asked all the same.
		const refused = await setRole(owner, first);
		const { error } = (await refused.json()) as {
			error: { code: string; details: ConfirmDetails };
		};
		expect(error.code).toBe("TWO_STEP_REQUIRED");
		expect(error.details.reason).toBe("always");
		expect(error.details.action).toStartWith(
			`PUT /api/admin/staff/${first.id} #`
		);
		// A check for nothing in particular does not open it.
		expect(await outcome(confirm(owner, one))).toBe("200");
		const always = "403 TWO_STEP_REQUIRED always";
		expect(await outcome(setRole(owner, first))).toBe(always);

		expect(await outcome(confirm(owner, two, error.details.action))).toBe(
			"200"
		);
		expect(await outcome(setRole(owner, second))).toBe(always);
		expect(await outcome(setRole(owner, first, "admin"))).toBe(always);
		expect(await outcome(setRole(owner, first))).toBe("200");
		expect(await outcome(setRole(owner, first))).toBe(always);
		expect((await UserModel.findById(first.id).lean())?.role).toBe("mod");
		expect((await UserModel.findById(second.id).lean())?.role).toBe("user");

		// The pass runs out by itself.
		await confirm(owner, three, error.details.action);
		await TwoStepProofModel.updateMany(
			{ userId: owner.id },
			{ $set: { "once.expiresAt": new Date(Date.now() - 1000) } }
		);
		expect(await outcome(setRole(owner, first))).toBe(always);
	});
});

describe("staff tools outside the admin area", () => {
	/** A thread of a player, which only its author and staff may delete. */
	const playerThread = async (): Promise<string> => {
		const author = await makeUser("user");
		const thread = await ForumThreadModel.create({
			authorId: new mongoose.Types.ObjectId(author.id),
			message: "hello",
			steamId: author.steamId,
			title: "A thread of a player",
		});
		return String(thread._id);
	};
	const remove = (user: Person, id: string, key?: string) =>
		call("DELETE", `/api/forum/threads/${id}`, { key, user });

	test("a moderation button opens the setup, then the same request works", async () => {
		const mod = await makeUser("mod");
		const id = await playerThread();
		await switchRuleOn();
		const key = crypto.randomUUID();
		expect(await outcome(remove(mod, id, key))).toBe("403 TWO_STEP_SETUP");
		await setUpApp(call, mod);
		expect(await outcome(remove(mod, id, key))).toBe("200");
	});

	test("the buttons stay, what is hidden stays hidden", async () => {
		const mod = await makeUser("mod");
		const player = await makeUser("user");
		const id = await playerThread();
		const flags = async (user: Person) => {
			const res = await call("GET", `/api/forum/threads/${id}`, { user });
			const body = (await res.json()) as {
				viewer?: { canDelete: boolean; canEdit: boolean };
			};
			return [res.status, body.viewer?.canDelete, body.viewer?.canEdit];
		};
		await switchRuleOn();
		expect(await flags(mod)).toEqual([200, true, false]);
		expect(await flags(player)).toEqual([200, false, false]);

		// The edit button of patch notes, without the drafts behind it.
		const admin = await makeUser("admin");
		await PatchModel.create({ content: "Draft notes", number: "9.9.1" });
		const patches = async () => {
			const res = await call("GET", "/api/social/patches", { user: admin });
			const body = (await res.json()) as {
				canEdit: boolean;
				drafts: unknown[];
			};
			return [body.canEdit, body.drafts.length];
		};
		expect(await patches()).toEqual([true, 0]);
		await setUpApp(call, admin);
		expect(await patches()).toEqual([true, 1]);
	});

	test("on a second device it asks for the check, then works", async () => {
		const mod = await makeUser("mod");
		const id = await playerThread();
		await switchRuleOn();
		const { recoveryCodes } = await setUpApp(call, mod);
		const phone = await otherDevice(mod);
		const key = crypto.randomUUID();
		expect(await outcome(remove(phone, id, key))).toBe(
			"403 TWO_STEP_REQUIRED session"
		);
		expect(await outcome(confirm(phone, recoveryCodes[0] ?? ""))).toBe("200");
		expect(await outcome(remove(phone, id, key))).toBe("200");
	});

	test("a player gets the plain refusal, a missing thread stays missing", async () => {
		const [player, mod] = [await makeUser("user"), await makeUser("mod")];
		const id = await playerThread();
		await switchRuleOn();
		expect(await outcome(remove(player, id))).toBe("403 FORBIDDEN");
		const missing = String(new mongoose.Types.ObjectId());
		expect(await outcome(remove(mod, missing))).toBe("404 THREAD_NOT_FOUND");
	});

	test("another contact email on a staff account is a critical change", async () => {
		const [mod, player] = [await makeUser("mod"), await makeUser("user")];
		const change = (user: Person, contactEmail: string) =>
			outcome(
				call("PATCH", "/api/core/settings/general", {
					body: { contactEmail },
					user,
				})
			);
		await switchRuleOn();
		expect(await change(player, "player@example.test")).toBe("200");
		expect(await change(mod, "mod@example.test")).toBe("403 TWO_STEP_SETUP");
		const { recoveryCodes } = await setUpApp(call, mod);
		expect(await change(mod, "mod@example.test")).toBe("200");
		await ageProof(mod, 31);
		// The form sends the address it has along with other fields.
		expect(await change(mod, "Mod@example.test")).toBe("200");
		expect(await change(mod, "")).toBe("403 TWO_STEP_REQUIRED critical");
		await confirm(mod, recoveryCodes[0] ?? "");
		expect(await change(mod, "")).toBe("200");
	});
});

describe("who never meets it", () => {
	test("players", async () => {
		const player = await makeUser("user");
		await switchRuleOn();
		expect((await me(player)).twoStep).toBeUndefined();
		expect(await outcome(readTeam(player))).toBe("403 FORBIDDEN");
		expect(
			await outcome(call("GET", "/api/core/two-step", { user: player }))
		).toBe("403 FORBIDDEN");
		expect(await outcome(call("GET", "/api/core/two-step"))).toBe(
			"401 UNAUTHORIZED"
		);
	});

	test("automated jobs with their own key", async () => {
		const admin = await makeUser("admin");
		await switchRuleOn();
		const headers = { authorization: `Bearer ${JOBS_KEY}` };
		expect(await outcome(call("GET", "/api/jobs", { headers }))).toBe("200");
		// Past the door: there is no job of this name.
		expect(
			await outcome(call("POST", "/api/jobs/no-such-job/run", { headers }))
		).toBe("404 NOT_FOUND");
		// The same route from a staff session is behind it.
		expect(await outcome(call("GET", "/api/jobs", { user: admin }))).toBe(
			"403 TWO_STEP_SETUP"
		);
	});
});
