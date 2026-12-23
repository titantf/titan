// The table "which change is which hint": every topic is fed, own hints name
// the owner and nobody else, and the routes read ids only.
import { describe, expect, test } from "bun:test";
import { LIVE_TOPICS, type LiveTopic, liveScopeOf } from "@hype/contracts/live";
import {
	ActivityModel,
	CoinflipModel,
	CommunityChallengeWeekModel,
	EventCommentModel,
	EventModel,
	EventRegistrationModel,
	ExchangeOrderModel,
	GamePresenceModel,
	GameServerModel,
	GuildEventModel,
	NotificationModel,
	PostModel,
	ProfileModel,
	ServerLiveModel,
	SessionModel,
	TradeOfferModel,
	UserChallengeModel,
	UserModel,
} from "@hype/db";

import type { ChangeEvent } from "../../lib/change-stream";
import { hintEventOf, type LiveHintSpec, type LiveHubEvent } from "./hub";
import type { LiveDoc, LiveRoute } from "./mapper";
import { oid } from "./test-helpers";
import { liveTopicRoutes } from "./topic-routes";

const routes = liveTopicRoutes();
const coll = (model: { collection: { collectionName: string } }) =>
	model.collection.collectionName;
const routesOf = (collection: string): LiveRoute[] =>
	routes.filter((route) => route.collection === collection);

/** A document that has every field any route needs, each with its own value. */
const FULL_DOC: LiveDoc = {
	challengeId: oid(0xc1),
	eventId: oid(0xe1),
	giveawayId: oid(0x91),
	/** Only a guestbook post has one, and those give no hints. */
	guestbookOfId: null,
	guildOnly: "false",
	number: 77,
	partnerId: oid(0xb0),
	/** Only a reply has one (REPLY_DOC). */
	postId: null,
	receiverId: oid(0xb0),
	recipientId: oid(0xa1),
	senderId: oid(0xa1),
	serverId: oid(0x51),
	setId: oid(0x5e),
	userId: oid(0xa1),
	visibility: "public",
};

const REPLY_DOC: LiveDoc = { ...FULL_DOC, postId: oid(0xd1) };

const changeOf = (route: LiveRoute, operationType: string): ChangeEvent => ({
	_id: 1,
	documentKey: { _id: oid(0xd0) },
	ns: { coll: route.collection },
	operationType,
});

/** Everything the table publishes for a change of `collection`. */
function eventsFor(
	collection: string,
	operationType: string,
	doc: LiveDoc | null
): LiveHubEvent[] {
	return routesOf(collection)
		.filter((route) =>
			(route.operations as readonly string[]).includes(operationType)
		)
		.flatMap((route) =>
			(route.hints?.(doc, changeOf(route, operationType)) ?? []).map(
				hintEventOf
			)
		)
		.filter((event): event is LiveHubEvent => event !== null);
}

const hintOf = (event: LiveHubEvent) =>
	event.kind === "hint"
		? { audience: event.audience, id: event.id, topic: event.topic }
		: null;

describe("the table", () => {
	test("every topic of the contract is fed by a route", () => {
		const fed = new Set<LiveTopic>();
		for (const route of routes) {
			for (const operation of route.operations) {
				for (const doc of [FULL_DOC, REPLY_DOC]) {
					for (const spec of route.hints?.(doc, changeOf(route, operation)) ??
						[]) {
						fed.add(spec.topic);
					}
				}
			}
		}
		expect([...fed].sort()).toEqual([...LIVE_TOPICS].sort());
	});

	test("routes have unique names, a collection and at least one operation", () => {
		expect(new Set(routes.map((r) => r.name)).size).toBe(routes.length);
		for (const route of routes) {
			expect(route.collection.length).toBeGreaterThan(0);
			expect(route.operations.length).toBeGreaterThan(0);
			expect(route.control).toBeUndefined();
		}
	});

	test("routes read id fields only, from a reviewed list", () => {
		const reviewed = new Set(Object.keys(FULL_DOC));
		for (const route of routes) {
			for (const field of route.needs ?? []) {
				expect(reviewed.has(field)).toBe(true);
			}
		}
	});

	test("no hint route reads sessions, and the user route only tells the user itself", () => {
		expect(routesOf(coll(SessionModel))).toEqual([]);
		for (const route of routesOf(coll(UserModel))) {
			expect(route.operations).toEqual(["update", "replace"]);
			expect(route.needs).toBeUndefined();
		}
		expect(eventsFor(coll(UserModel), "update", null).map(hintOf)).toEqual([
			{
				audience: { kind: "users", userIds: [oid(0xd0)] },
				id: undefined,
				topic: "me",
			},
		]);
	});

	test("counters and heartbeats nobody watches do not count as changes", () => {
		const fieldsOf = (model: Parameters<typeof coll>[0]) =>
			routesOf(coll(model)).flatMap((route) => {
				expect(route.fields).toBeDefined();
				return [...(route.fields ?? [])];
			});
		expect(fieldsOf(ServerLiveModel)).toEqual(["revision"]);
		const profile = fieldsOf(ProfileModel);
		expect(profile).toContain("credits");
		// `status` counts: it is the server the player is on (Me.playing, #758).
		expect(profile).toContain("status");
		for (const noisy of ["lastSeenWebAt", "campaignProgress"]) {
			expect(profile).not.toContain(noisy);
		}
		expect(fieldsOf(GamePresenceModel)).toEqual(["endedAt"]);
		const server = fieldsOf(GameServerModel);
		for (const noisy of [
			"lastHeartbeatAt",
			"lastPingId",
			"apiKeyHash",
			"previousApiKeyHash",
			"updatedAt",
		]) {
			expect(server).not.toContain(noisy);
		}
		expect(fieldsOf(UserModel).sort()).toEqual(["image", "name", "role"]);
	});
});

describe("activity posts", () => {
	const post = coll(PostModel);

	test("a new guild-only post, reply or guestbook post tells nobody; every other post does", () => {
		expect(eventsFor(post, "insert", { postId: oid(0xd1) })).toEqual([]);
		expect(eventsFor(post, "insert", { guestbookOfId: oid(0xa1) })).toEqual([]);
		expect(eventsFor(post, "insert", { guildOnly: true })).toEqual([]);
		expect(eventsFor(post, "insert", {}).map(hintOf)).toMatchObject([
			{ topic: "social" },
		]);
	});

	test("counts name a post for everyone, and never a reply or a guild-only post", () => {
		const counts = routes.find((route) => route.name === "social:counts");
		expect(counts?.fields).toEqual(["commentCount", "likeCount"]);
		expect(eventsFor(post, "update", {}).map(hintOf)).toEqual([
			{ audience: { kind: "public" }, id: undefined, topic: "social" },
			{ audience: { kind: "public" }, id: oid(0xd0), topic: "post-counts" },
		]);
		const unnamed = {
			audience: { kind: "signed-in" },
			id: undefined,
			topic: "reply-counts",
		};
		for (const doc of [{ postId: oid(0xd1) }, { guildOnly: true }]) {
			expect(eventsFor(post, "update", doc).map(hintOf)).toEqual([
				unnamed as never,
			]);
		}
		expect(eventsFor(post, "update", { guestbookOfId: oid(0xa1) })).toEqual([]);
		// A post that could not be read may be any of them.
		expect(counts?.hints?.(null, changeOf(counts, "update"))).toEqual([]);
	});
});

describe("own hints", () => {
	const ownTopics = LIVE_TOPICS.filter((t) => liveScopeOf(t) === "own");

	test("every own hint names users of the row, or is the shared weekly challenge, a guild log line or a reply's counts", () => {
		const shared = [
			coll(CommunityChallengeWeekModel),
			coll(GuildEventModel),
			coll(PostModel),
		];
		for (const route of routes) {
			for (const operation of route.operations) {
				const specs: LiveHintSpec[] =
					route.hints?.(FULL_DOC, changeOf(route, operation)) ?? [];
				for (const spec of specs) {
					if (liveScopeOf(spec.topic) !== "own") {
						expect("users" in spec || "everyone" in spec).toBe(false);
						continue;
					}
					if ("everyone" in spec) {
						expect(shared).toContain(route.collection);
						continue;
					}
					expect("users" in spec).toBe(true);
					const users = "users" in spec ? spec.users : [];
					expect(users.length).toBeGreaterThan(0);
					// An owner field of the row, or the row itself (the user collection).
					const owners: readonly (string | null | undefined)[] = [
						oid(0xa1),
						oid(0xb0),
						oid(0xd0),
					];
					for (const user of users) {
						expect(owners).toContain(user);
					}
				}
			}
		}
	});

	test("a row whose owner is unknown produces no own hint at all", () => {
		const published = routes.flatMap((route) =>
			route.collection === coll(UserModel) ||
			route.collection === coll(CommunityChallengeWeekModel)
				? []
				: (["delete", "update"] as const)
						.filter((operation) => route.operations.includes(operation))
						.flatMap((operation) =>
							(route.hints?.(null, changeOf(route, operation)) ?? []).map(
								hintEventOf
							)
						)
		);
		for (const event of published) {
			if (event?.kind === "hint") {
				expect(ownTopics).not.toContain(event.topic as never);
				expect(["public", "admin"]).toContain(event.audience.kind);
			}
		}
	});

	test("a notification tells its recipient, and staff when it is new", () => {
		const doc = { recipientId: oid(0xa1) };
		expect(
			eventsFor(coll(NotificationModel), "insert", doc).map(hintOf)
		).toEqual([
			{
				audience: { kind: "users", userIds: [oid(0xa1)] },
				id: undefined,
				topic: "me",
			},
			{ audience: { kind: "admin" }, id: undefined, topic: "admin-activity" },
		]);
		expect(
			eventsFor(coll(NotificationModel), "update", doc).map(hintOf)
		).toEqual([
			{
				audience: { kind: "users", userIds: [oid(0xa1)] },
				id: undefined,
				topic: "me",
			},
		]);
	});

	test("a trade offer tells both sides and nobody else", () => {
		expect(
			eventsFor(coll(TradeOfferModel), "update", {
				partnerId: oid(0xb0),
				senderId: oid(0xa1),
			}).map(hintOf)
		).toEqual([
			{
				audience: { kind: "users", userIds: [oid(0xa1), oid(0xb0)] },
				id: undefined,
				topic: "trades",
			},
		]);
	});

	test("an exchange order tells its user, and the staff queue without the user", () => {
		const events = eventsFor(coll(ExchangeOrderModel), "insert", {
			userId: oid(0xa1),
		}).map(hintOf);
		expect(events).toEqual([
			{
				audience: { kind: "users", userIds: [oid(0xa1)] },
				id: undefined,
				topic: "orders",
			},
			{ audience: { kind: "admin" }, id: undefined, topic: "admin-orders" },
		]);
	});

	test("challenge progress tells its user; the boards get ids of the challenge and set only", () => {
		expect(
			eventsFor(coll(UserChallengeModel), "update", {
				challengeId: oid(0xc1),
				setId: oid(0x5e),
				userId: oid(0xa1),
			}).map(hintOf)
		).toEqual([
			{
				audience: { kind: "users", userIds: [oid(0xa1)] },
				id: undefined,
				topic: "challenges",
			},
			{
				audience: { kind: "public" },
				id: `challenge:${oid(0xc1)}`,
				topic: "challenge-boards",
			},
			{
				audience: { kind: "public" },
				id: `set:${oid(0x5e)}`,
				topic: "challenge-boards",
			},
		]);
	});
});

describe("public hints", () => {
	test("a coinflip carries its public number", () => {
		expect(
			eventsFor(coll(CoinflipModel), "update", { number: 77 }).map(hintOf)
		).toEqual([{ audience: { kind: "public" }, id: "77", topic: "coinflips" }]);
	});

	test("a server or event, which may be disabled or unpublished, is never named to the public", () => {
		const publicTopic = (topic: LiveTopic) => ({
			audience: { kind: "public" } as const,
			id: undefined,
			topic,
		});
		for (const operation of ["insert", "update", "delete"]) {
			expect(
				eventsFor(coll(ServerLiveModel), operation, FULL_DOC).map(hintOf)
			).toEqual([publicTopic("servers")]);
			for (const model of [
				EventModel,
				EventCommentModel,
				EventRegistrationModel,
			]) {
				expect(eventsFor(coll(model), operation, FULL_DOC).map(hintOf)).toEqual(
					[publicTopic("events")]
				);
			}
		}
		// The listing fields of a server: the public hears the topic, admins the id.
		const registry = routes.find((route) => route.name === "servers:registry");
		if (!registry) {
			throw new Error("the servers:registry route is missing");
		}
		expect(
			(registry.hints?.(FULL_DOC, changeOf(registry, "update")) ?? [])
				.map(hintEventOf)
				.map((event) => (event ? hintOf(event) : null))
		).toEqual([
			publicTopic("servers"),
			{ audience: { kind: "admin" }, id: oid(0xd0), topic: "admin-game-sync" },
		]);
	});

	test("a private activity entry makes no hint", () => {
		expect(
			eventsFor(coll(ActivityModel), "insert", { visibility: "private" })
		).toEqual([]);
		expect(
			eventsFor(coll(ActivityModel), "insert", { visibility: "public" }).map(
				hintOf
			)
		).toEqual([
			{ audience: { kind: "public" }, id: undefined, topic: "activity" },
		]);
	});
});
