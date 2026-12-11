// HTTP tests for /api/secret-santa: what a signed-out visitor and a new
// account get, validation, and one event played from sign-up to opening by
// three players with the anonymity of every response a recipient can get
// before they open their parcel. Chat: secret-santa-chat.routes.test.ts;
// staff: secret-santa-staff.routes.test.ts.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";

import { clearTestDatabase, SERVER_TEST_DB_URL } from "../testing/db";
// Type-only: erased, so the harness loads after the environment is set.
import type { TestUser } from "./secret-santa/test-harness";

const WISH_RE = /^wish \d$/u;

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";

const { mongoose, ProfileModel, SecretSantaEntryModel } = await import(
	"@hype/db"
);
const {
	call,
	eventId,
	giveItems,
	inOrder,
	makeEventAt,
	makeUser,
	matchedTrio,
	moveTo,
	santa,
	traceOf,
} = await import("./secret-santa/test-harness");
const { runDeadline } = await import("../services/secret-santa/deadline");

beforeAll(async () => {
	await mongoose.connection.asPromise();
}, 60_000);
beforeEach(async () => {
	await clearTestDatabase();
});
afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

/** Every JSON a player can read, as one string. */
async function everythingFor(user: TestUser): Promise<string> {
	const state = await santa("GET", "/state", user);
	const parts = [
		state.text,
		(await santa("GET", "/band", user)).text,
		(await santa("GET", "/giftable", user)).text,
		(await call("GET", "/core/notifications", user)).text,
		(await call("GET", "/core/me", user)).text,
		(await call("GET", "/core/viewer", user)).text,
		(await santa("GET", "/admin/overview", user)).text,
		(await santa("GET", "/admin/grinches", user)).text,
	];
	const threads: { id: string }[] = state.json?.viewer?.threads ?? [];
	await inOrder(threads, async (thread) => {
		const messages = await santa("GET", `/threads/${thread.id}/messages`, user);
		const staff = await santa("GET", `/admin/threads/${thread.id}`, user);
		parts.push(messages.text, staff.text);
	});
	return parts.join("\n");
}

/** No id, SteamID, name or avatar of `of` anywhere in `text`. */
const expectNoTrace = (text: string, of: TestUser) =>
	expect(traceOf(text, of)).toEqual([]);

describe("signed out and not eligible", () => {
	test("the page state is public, every action needs a session", async () => {
		await makeEventAt("signup");
		const state = await santa("GET", "/state", null);
		expect(state.status).toBe(200);
		expect(state.json.viewer).toBeNull();
		expect(state.json.event.stage).toBe("signup");
		expect(state.json.event.minItemValueCents).toBe(500);
		expect((await santa("GET", "/band", null)).json.band.stage).toBe("signup");
		const routes = [
			["PUT", "/entry"],
			["DELETE", "/entry"],
			["POST", "/entry/confirm"],
			["GET", "/giftable"],
			["PUT", "/gift"],
			["DELETE", "/gift"],
			["POST", "/parcel/open"],
			["GET", "/threads/0123456789abcdef01234567/messages"],
			["POST", "/threads/0123456789abcdef01234567/messages"],
			["POST", "/threads/0123456789abcdef01234567/report"],
			["GET", "/admin/overview"],
		] as const;
		await inOrder(routes, async ([method, path]) => {
			const res = await santa(method, path, null, {
				body: method === "GET" ? undefined : {},
			});
			expect(res.status).toBe(401);
		});
	});

	test("a new account is told exactly what is missing", async () => {
		await makeEventAt("signup");
		const fresh = await makeUser("user", { hours: 2, score: 6400 });
		const state = await santa("GET", "/state", fresh);
		expect(state.json.viewer.eligibility).toEqual({
			eligible: false,
			missing: [
				{ code: "LEVEL", have: 6, need: 10 },
				{ code: "HOURS", have: 2, need: 10 },
			],
		});
		const join = await santa("PUT", "/entry", fresh, {
			body: { likes: [], wish: "" },
		});
		expect(join.status).toBe(403);
		expect(join.json.error.code).toBe("NOT_ELIGIBLE");
		expect(join.json.error.details.missing).toHaveLength(2);
	});

	test("validation and the idempotency key", async () => {
		await makeEventAt("signup");
		const player = await makeUser();
		const put = (body: unknown, entryKey?: string | null) =>
			santa("PUT", "/entry", player, { body, key: entryKey });
		expect((await put({ likes: [], wish: "x".repeat(281) })).status).toBe(400);
		expect(
			(await put({ likes: [{ kind: "nope", value: "x" }], wish: "" })).status
		).toBe(400);
		const noKey = await put({ likes: [], wish: "hi" }, null);
		expect(noKey.status).toBe(400);
		expect(noKey.json.error.code).toBe("IDEMPOTENCY_KEY_REQUIRED");
		const key = crypto.randomUUID();
		expect((await put({ likes: [], wish: "hi" }, key)).status).toBe(200);
		expect((await put({ likes: [], wish: "hi" }, key)).status).toBe(200);
		expect(await SecretSantaEntryModel.countDocuments({})).toBe(1);
		const gift = (body: unknown) => santa("PUT", "/gift", player, { body });
		const six = Array.from({ length: 6 }, () => "0123456789abcdef01234567");
		expect((await gift({ card: "", items: six, paper: "kraft" })).status).toBe(
			400
		);
		expect((await gift({ card: "", items: [], paper: "kraft" })).status).toBe(
			400
		);
		expect(
			(await gift({ card: "", items: ["x"], paper: "kraft" })).status
		).toBe(400);
		expect(
			(await gift({ card: "", items: six.slice(0, 1), paper: "glitter" }))
				.status
		).toBe(400);
		expect(
			(
				await gift({
					card: "c".repeat(501),
					items: six.slice(0, 1),
					paper: "kraft",
				})
			).status
		).toBe(400);
	});
});

describe("an event from sign-up to opening", () => {
	test("no response names the Santa before the recipient opens the parcel", async () => {
		const { giver, players, recipient, third } = await matchedTrio();
		// Matched: the giver sees the recipient, the recipient sees nothing of the giver.
		const giverState = await santa("GET", "/state", giver);
		expect(giverState.json.viewer.recipient.name).toBe(recipient.name);
		expect(giverState.json.viewer.recipient.wish).toMatch(WISH_RE);
		expect(giverState.json.viewer.recipient.profileHref).toBe(
			`/u/${recipient.steamId}`
		);
		expect(giverState.json.viewer.threads).toHaveLength(2);
		expectNoTrace(await everythingFor(recipient), giver);

		// Everyone wraps; the giver also writes to the recipient.
		await inOrder(players, async (player) => {
			const wrapped = await santa("PUT", "/gift", player, {
				body: {
					card: `from ${player.name}`,
					items: await giveItems(player, 2),
					paper: "pine",
				},
			});
			expect(wrapped.status).toBe(200);
			expect(wrapped.json.viewer.outgoing.items).toHaveLength(2);
			expect(wrapped.json.viewer.outgoing.canUnwrap).toBe(true);
			if (player === recipient) {
				expectNoTrace(wrapped.text, giver);
			}
		});
		const giverThread = giverState.json.viewer.threads.find(
			(t: { role: string }) => t.role === "santa"
		);
		expect(giverThread.counterpart).toBe(recipient.name);
		const sent = await santa(
			"POST",
			`/threads/${giverThread.id}/messages`,
			giver,
			{
				body: { text: "  Hello\u0000 from the north  " },
			}
		);
		expect(sent.status).toBe(201);
		expect(sent.json.message).toMatchObject({
			from: "santa",
			mine: true,
			text: "Hello from the north",
		});
		const read = await santa(
			"GET",
			`/threads/${giverThread.id}/messages`,
			recipient
		);
		expect(read.json.counterpart).toBe("Your Secret Santa");
		expect(read.json.role).toBe("recipient");
		expect(read.json.items).toHaveLength(1);
		expect(read.json.items[0]).toMatchObject({ from: "santa", mine: false });
		const reply = await santa(
			"POST",
			`/threads/${giverThread.id}/messages`,
			recipient,
			{
				body: { text: "Thank you, whoever you are" },
			}
		);
		expectNoTrace(reply.text, giver);
		const polled = await santa(
			"GET",
			`/threads/${giverThread.id}/messages?after=${read.json.items[0].id}`,
			giver
		);
		expect(polled.json.items.map((m: { text: string }) => m.text)).toEqual([
			"Thank you, whoever you are",
		]);
		// The third player is not in this chat.
		expect(
			(await santa("GET", `/threads/${giverThread.id}/messages`, third)).status
		).toBe(404);
		expect(
			(
				await santa("POST", `/threads/${giverThread.id}/messages`, third, {
					body: { text: "hi" },
				})
			).status
		).toBe(404);
		expectNoTrace(await everythingFor(recipient), giver);

		// Gift submissions close; the parcel waits on the shelf, sender hidden.
		await moveTo("final");
		expect((await runDeadline(await eventId(), new Date())).status).toBe(
			"relinked"
		);
		const waiting = await santa("GET", "/state", recipient);
		expect(waiting.json.viewer.incoming).toMatchObject({
			canOpen: false,
			card: null,
			items: null,
			paper: "pine",
			santa: null,
			state: "wrapped",
		});
		expect(waiting.json.viewer.outgoing.canChange).toBe(false);
		expectNoTrace(await everythingFor(recipient), giver);
		expect(
			(await santa("POST", "/parcel/open", recipient)).json.error.code
		).toBe("NOT_OPEN_YET");
		expect((await santa("DELETE", "/gift", recipient)).json.error.code).toBe(
			"GIFT_CLOSED"
		);
		await moveTo("waiting");
		expectNoTrace(await everythingFor(recipient), giver);

		// Opening day: still secret until the parcel is opened, then revealed.
		await moveTo("open");
		expectNoTrace(await everythingFor(recipient), giver);
		const opened = await santa("POST", "/parcel/open", recipient);
		expect(opened.status).toBe(200);
		expect(opened.json.viewer.incoming.santa.name).toBe(giver.name);
		expect(opened.json.viewer.incoming.card).toBe(`from ${giver.name}`);
		expect(opened.json.viewer.incoming.items).toHaveLength(2);
		const again = await santa("POST", "/parcel/open", recipient);
		expect(again.status).toBe(200);
		expect((await santa("GET", "/giftable", recipient)).json.total).toBe(2);
		const after = await santa(
			"GET",
			`/threads/${giverThread.id}/messages`,
			recipient
		);
		expect(after.json.counterpart).toBe(giver.name);
		// The third player has not opened: their Santa (the recipient) stays secret.
		expectNoTrace(await everythingFor(third), recipient);
	});

	test("a private profile takes part; the Santa gets no profile link", async () => {
		const { giver, recipient } = await matchedTrio();
		await ProfileModel.updateOne(
			{ userId: recipient.id },
			{ $set: { "settings.privateProfile": true } }
		);
		const state = await santa("GET", "/state", giver);
		expect(state.json.viewer.recipient.name).toBe(recipient.name);
		expect(state.json.viewer.recipient.profileHref).toBeNull();
		expect(state.text).not.toContain(recipient.steamId);
	});
});
