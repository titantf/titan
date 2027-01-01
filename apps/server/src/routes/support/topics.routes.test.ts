// Public support topics (#166), end to end through the app: what a visitor, a
// player, the owner and staff get from every route a ticket or a topic is read
// by. The rules themselves are in services/support/topics.test.ts.
import { beforeAll, describe, expect, test } from "bun:test";
import type { TicketThread } from "@hype/contracts/support";
import type {
	TopicDetail,
	TopicList,
	TopicState,
} from "@hype/contracts/support-topics";
import { ProfileModel, ServerLogModel, SupportTopicModel } from "@hype/db";

import type { SessionUser } from "../../testing/session-users";
import { loadParityAdminSuite } from "../admin/parity-admin.fixtures";

const { call, makeUser, staff } = await loadParityAdminSuite();

const TOPICS = "/api/support/topics";
const ADMIN = "/api/support/admin/topics";
const TICKETS = "/api/support/tickets";
const SECRET = "xylophone";

const json = async <T>(res: Response) => (await res.json()) as T;
const codeOf = async (res: Response) =>
	(await json<{ error: { code: string } }>(res)).error.code;

let owner: SessionUser;
let other: SessionUser;
beforeAll(async () => {
	await SupportTopicModel.init();
	owner = await makeUser("user", "Olive");
	other = await makeUser("user", "Otto");
}, 60_000);

async function open(fields: Record<string, unknown> = {}) {
	return await call("POST", TICKETS, {
		body: {
			category: "General",
			message: "Where do I change my flag?",
			subject: "Flag question",
			...fields,
		},
		user: owner,
	});
}
const opened = async (fields: Record<string, unknown> = {}) => {
	const res = await open(fields);
	expect(res.status).toBe(201);
	return (await json<{ number: number }>(res)).number;
};
const publish = (number: number, replyIds: string[], user = owner) =>
	call("PUT", `${TICKETS}/${number}/topic`, { body: { replyIds }, user });
const moderate = (number: number, action: string, user?: SessionUser) =>
	call("PATCH", `${ADMIN}/${number}`, { body: { action }, user });

describe("public support topics (#166)", () => {
	test("from a private ticket to a public topic and back", async () => {
		const number = await opened();
		await call("POST", `${TICKETS}/${number}/replies`, {
			body: { message: `My ${SECRET} is private` },
			user: owner,
		});
		const url = `${TOPICS}/${number}`;
		// Private: nobody but the owner and staff knows of it.
		expect((await call("GET", url)).status).toBe(404);
		expect((await call("GET", url, { user: owner })).status).toBe(404);
		expect((await call("GET", url, { user: staff.mod })).status).toBe(404);

		// Only the owner can say yes: not a visitor, a player or staff.
		expect(
			(
				await call("PUT", `${TICKETS}/${number}/topic`, {
					body: { replyIds: [] },
				})
			).status
		).toBe(401);
		expect((await publish(number, [], other)).status).toBe(404);
		expect((await publish(number, [], staff.root)).status).toBe(404);
		const saved = await publish(number, []);
		expect(saved.status).toBe(200);
		expect(await json<TopicState>(saved)).toEqual({
			locked: false,
			number,
			shared: true,
			visibility: "public",
		});

		const topic = await call("GET", url);
		expect(topic.status).toBe(200);
		const detail = await json<TopicDetail>(topic);
		expect(Object.keys(detail).sort()).toEqual([
			"answered",
			"author",
			"category",
			"createdAt",
			"excerpt",
			"locked",
			"number",
			"posts",
			"shared",
			"title",
			"visibility",
		]);
		expect(JSON.stringify(detail)).not.toContain(SECRET);
		// The ticket itself is as private as before.
		expect((await call("GET", `${TICKETS}/${number}`)).status).toBe(401);
		expect(
			(await call("GET", `${TICKETS}/${number}`, { user: other })).status
		).toBe(404);

		const back = await call("DELETE", `${TICKETS}/${number}/topic`, {
			user: other,
		});
		expect(back.status).toBe(404);
		expect(
			(await call("DELETE", `${TICKETS}/${number}/topic`, { user: owner }))
				.status
		).toBe(200);
		expect((await call("GET", url)).status).toBe(404);
		expect((await call("GET", url, { user: other })).status).toBe(404);
		expect((await call("GET", url, { user: owner })).status).toBe(200);
	});

	test("opening as public; private is the default", async () => {
		const number = await opened({ public: true, subject: "Opened public" });
		expect((await call("GET", `${TOPICS}/${number}`)).status).toBe(200);
		const refused = await open({ category: "Cheating", public: true });
		expect(refused.status).toBe(400);
		expect(await codeOf(refused)).toBe("TOPIC_CATEGORY");
	});

	test("list, filter and site search show public words only", async () => {
		const number = await opened({
			message: "The kazoo is too loud",
			public: true,
			subject: "Loud sounds",
		});
		await call("POST", `${TICKETS}/${number}/replies`, {
			body: { message: `A later ${SECRET}` },
			user: owner,
		});
		const list = async (query: string) =>
			(
				await json<TopicList>(await call("GET", `${TOPICS}?${query}`))
			).items.map((item) => item.number);
		expect(await list("q=kazoo")).toEqual([number]);
		expect(await list(`q=${SECRET}`)).toEqual([]);
		expect(await list("q=kazoo&category=Forum")).toEqual([]);
		expect((await call("GET", `${TOPICS}?category=Cheating`)).status).toBe(400);
		const find = async (q: string) =>
			JSON.stringify(
				await json(await call("GET", `/api/core/search?q=${q}`))
			).includes(`/support/topics/${number}`);
		expect(await find("Loud")).toBe(true);
		expect(await find(SECRET)).toBe(false);
		await moderate(number, "hide", staff.mod);
		expect(await list("q=kazoo")).toEqual([]);
		expect(await find("Loud")).toBe(false);
	});

	test("the staff role of an undercover author is not in the answer", async () => {
		const author = await makeUser("mod", "Una");
		const made = await call("POST", TICKETS, {
			body: {
				category: "General",
				message: "Where is the ocarina?",
				public: true,
				subject: "Ocarina",
			},
			user: author,
		});
		expect(made.status).toBe(201);
		const { number } = await json<{ number: number }>(made);
		const rolesOf = async () => {
			const one = await call("GET", `${TOPICS}/${number}`);
			const list = await call("GET", `${TOPICS}?q=ocarina`);
			return [
				(await json<TopicDetail>(one)).author.role,
				...(await json<TopicList>(list)).items.map((item) => item.author.role),
			];
		};
		expect(await rolesOf()).toEqual(["mod", "mod"]);
		await ProfileModel.updateOne(
			{ steamId: author.steamId },
			{ $set: { "settings.undercover": true } }
		);
		expect(await rolesOf()).toEqual(["user", "user"]);
	});

	test("staff make private, allow again and lock; players cannot", async () => {
		const number = await SupportTopicModel.findOne({ title: "Opened public" })
			.lean()
			.then((topic) => topic?.number ?? 0);
		const url = `${TOPICS}/${number}`;
		expect((await moderate(number, "hide")).status).toBe(401);
		expect((await moderate(number, "hide", owner)).status).toBe(403);
		expect((await moderate(number, "publish", staff.mod)).status).toBe(400);
		expect((await moderate(999_999, "hide", staff.mod)).status).toBe(404);

		expect((await moderate(number, "hide", staff.mod)).status).toBe(200);
		expect((await call("GET", url)).status).toBe(404);
		expect(
			(await call("GET", `/api/social/pages/topic/${number}/comments`)).status
		).toBe(404);
		const again = await publish(number, []);
		expect(again.status).toBe(409);
		expect(await codeOf(again)).toBe("TOPIC_STAFF_PRIVATE");

		const thread = await json<TicketThread>(
			await call("GET", `/api/support/admin/tickets/${number}`, {
				user: staff.mod,
			})
		);
		expect(thread.topic).toMatchObject({
			canPublish: false,
			current: { shared: true, visibility: "hidden" },
		});

		expect((await moderate(number, "show", staff.mod)).status).toBe(200);
		expect((await moderate(number, "lock", staff.mod)).status).toBe(200);
		expect((await json<TopicDetail>(await call("GET", url))).locked).toBe(true);
		const comment = await call(
			"POST",
			`/api/social/pages/topic/${number}/comments`,
			{ body: { content: "Me too" }, user: other }
		);
		expect(comment.status).toBe(409);
		const logs = await ServerLogModel.find({
			message: { $regex: `support topic #${number}$` },
		}).lean();
		expect(logs).toHaveLength(3);
	});
});
