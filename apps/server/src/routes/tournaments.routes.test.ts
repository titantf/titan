// /api/tournaments over HTTP (#108): with none running the page still opens,
// drafts stay with staff, only admins set one up, and two never overlap.
import { beforeEach, describe, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import {
	TOURNAMENT_ERROR_CODES as CODES,
	TOURNAMENTS_PATH,
} from "@hype/contracts/tournaments";
import {
	staffTournamentSchema,
	tournamentHubSchema,
	tournamentSchema,
} from "@hype/contracts/tournaments-schemas";

import {
	app,
	db,
	expectError,
	makeUser,
	ORIGIN,
	registerMediaUploadSuite,
	type SessionUser,
} from "../services/media/testing/kit";

registerMediaUploadSuite();

const DAY_MS = 86_400_000;

beforeEach(async () => {
	await db.TournamentModel.deleteMany({});
	await db.LawModuleModel.updateOne(
		{ code: "kill" },
		{ $set: { description: "Kills" } },
		{ upsert: true }
	);
});

async function call(
	user: SessionUser | null,
	method: string,
	path = "",
	body?: unknown
): Promise<Response> {
	return await app.request(`${TOURNAMENTS_PATH}${path}`, {
		body: body === undefined ? undefined : JSON.stringify(body),
		headers: {
			"content-type": "application/json",
			"idempotency-key": randomUUID(),
			origin: ORIGIN,
			...(user && { cookie: user.cookie }),
		},
		method,
	});
}

/** Two rounds of a day each, the first `days` from now. */
const inputOf = (days: number, name = "Battle") => {
	const at = (day: number) =>
		new Date(Date.now() + (days + day) * DAY_MS).toISOString();
	const round = (title: string, day: number) => ({
		endsAt: at(day + 1),
		keep: 100,
		name: title,
		startsAt: at(day),
		task: { code: "kill", goal: 20 },
	});
	return {
		name,
		rewards: [],
		rounds: [round("Qualifier", 0), round("Final", 1)],
	};
};

async function draft(staff: SessionUser, days: number, name?: string) {
	const res = await call(staff, "POST", "/admin", inputOf(days, name));
	expect(res.status).toBe(201);
	return staffTournamentSchema.parse(await res.json());
}

const hub = async () =>
	tournamentHubSchema.parse(await (await call(null, "GET")).json());

const lastLog = async (): Promise<string> => {
	const row = await db.ServerLogModel.findOne()
		.sort({ _id: -1 })
		.lean<{ message: string }>();
	return row?.message ?? "";
};

test("with no tournament the page has nothing to show and no error", async () => {
	expect(await hub()).toEqual({
		current: null,
		last: null,
		next: null,
		past: [],
	});
});

describe("staff", () => {
	test("only an admin sets one up, and the final keeps one player", async () => {
		const [player, mod] = [await makeUser(), await makeUser("mod")];
		for (const user of [player, mod]) {
			// biome-ignore lint/performance/noAwaitInLoops: one request at a time
			const refused = await call(user, "POST", "/admin", inputOf(1));
			expect(refused.status).toBe(403);
		}
		const made = await draft(await makeUser("admin"), 1);
		expect(made).toMatchObject({ name: "Battle", status: "draft" });
		expect(made.rounds.map((round) => round.keep)).toEqual([100, 1]);
		expect(await lastLog()).toContain('set up the tournament "Battle"');
	});

	test("rounds that overlap are refused", async () => {
		const body = inputOf(1);
		const [first] = body.rounds;
		const res = await call(await makeUser("admin"), "POST", "/admin", {
			...body,
			rounds: [first, first],
		});
		expect(res.status).toBe(400);
	});

	test("a draft is hidden until it is started", async () => {
		const staff = await makeUser("admin");
		const { id } = await draft(staff, 1);
		await expectError(await call(null, "GET", `/${id}`), 404, CODES.notFound);
		expect((await hub()).next).toBeNull();

		expect((await call(staff, "POST", `/admin/${id}/start`)).status).toBe(200);
		const shown = tournamentSchema.parse(
			await (await call(null, "GET", `/${id}`)).json()
		);
		expect(shown).toMatchObject({ me: null, players: 0, status: "scheduled" });
		expect((await hub()).next?.id).toBe(id);
		await expectError(
			await call(staff, "POST", `/admin/${id}/start`),
			409,
			CODES.notNow
		);
	});

	test("two cannot run at the same time, and none starts in the past", async () => {
		const staff = await makeUser("admin");
		const [one, two, old] = [
			await draft(staff, 1, "One"),
			await draft(staff, 2, "Two"),
			await draft(staff, -1, "Old"),
		];
		await call(staff, "POST", `/admin/${one.id}/start`);
		await expectError(
			await call(staff, "POST", `/admin/${two.id}/start`),
			409,
			CODES.overlap
		);
		await expectError(
			await call(staff, "POST", `/admin/${old.id}/start`),
			409,
			CODES.started
		);
		const moved = await call(staff, "PUT", `/admin/${two.id}`, inputOf(5));
		expect(moved.status).toBe(200);
		expect((await call(staff, "POST", `/admin/${two.id}/start`)).status).toBe(
			200
		);
	});

	test("a form opened before someone else's change does not undo it", async () => {
		const staff = await makeUser("admin");
		const { id, version } = await draft(staff, 1);
		// Starting it changes nothing the form has, so the form still saves.
		await call(staff, "POST", `/admin/${id}/start`);
		const save = (name: string) =>
			call(staff, "PUT", `/admin/${id}`, { ...inputOf(1, name), version });
		expect((await save("First")).status).toBe(200);
		await expectError(await save("Second"), 409, "CONFLICT");
		const shown = tournamentSchema.parse(
			await (await call(null, "GET", `/${id}`)).json()
		);
		expect(shown.name).toBe("First");
	});

	test("a started one is cancelled with a reason, never deleted", async () => {
		const staff = await makeUser("admin");
		const { id } = await draft(staff, 1);
		await call(staff, "POST", `/admin/${id}/start`);
		await expectError(
			await call(staff, "DELETE", `/admin/${id}`),
			409,
			CODES.notNow
		);
		const bare = await call(staff, "POST", `/admin/${id}/cancel`, {});
		expect(bare.status).toBe(400);
		const res = await call(staff, "POST", `/admin/${id}/cancel`, {
			reason: "Wrong dates",
		});
		expect(res.status).toBe(200);
		expect(await lastLog()).toContain("Wrong dates");
		await expectError(await call(null, "GET", `/${id}`), 404, CODES.notFound);

		const { id: other } = await draft(staff, 1);
		expect((await call(staff, "DELETE", `/admin/${other}`)).status).toBe(200);
	});
});
