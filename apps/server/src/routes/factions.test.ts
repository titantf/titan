// HTTP tests for /api/factions: create, join / request / invite, the
// 50-member cap, settings and disband. Ranks, kick, leave, transfer, the
// faction page, the leaderboard and the staff routes are in
// factions-ranks.test.ts. Every permission rule of the rank table
// (factionCan / canKickRank) is exercised through the API, both the allowed
// and the refused side.
import { describe, expect, test } from "bun:test";
import { FACTION_MAX_OPEN_REQUESTS } from "@hype/contracts/factions-limits";

import {
	call,
	createFaction,
	crew,
	errorCode,
	FactionMemberModel,
	FactionModel,
	FactionPendingModel,
	makeUser,
	mongoose,
	NotificationModel,
	rankOf,
} from "./factions-test-kit";

describe("create", () => {
	test("creates the faction with the creator as owner; tag is upper-cased", async () => {
		const owner = await makeUser();
		const res = await call("POST", "/", owner, {
			body: {
				color: "#ef4444",
				emblem: "skull",
				name: "  Red   Raiders ",
				tag: "rr1",
			},
		});
		expect(res.status).toBe(201);
		const { faction } = (await res.json()) as {
			faction: { memberCount: number; name: string; tag: string };
		};
		expect(faction).toMatchObject({
			memberCount: 1,
			name: "Red Raiders",
			tag: "RR1",
		});
		expect(await rankOf(owner)).toBe("owner");
	});

	test("one faction per player; tag and name are unique case-insensitively", async () => {
		const owner = await makeUser();
		const first = await createFaction(owner, {
			name: "Blue Moon",
			tag: "BLU1",
		});
		const again = await call("POST", "/", owner, {
			body: { color: "#3b82f6", emblem: "star", name: "Other", tag: "OTH1" },
		});
		expect(again.status).toBe(409);
		expect(await errorCode(again)).toBe("ALREADY_IN_FACTION");

		const other = await makeUser();
		const sameTag = await call("POST", "/", other, {
			body: { color: "#3b82f6", emblem: "star", name: "Fresh", tag: "blu1" },
		});
		expect(await errorCode(sameTag)).toBe("FACTION_TAG_TAKEN");
		const sameName = await call("POST", "/", other, {
			body: {
				color: "#3b82f6",
				emblem: "star",
				name: "blue MOON",
				tag: "NEW1",
			},
		});
		expect(await errorCode(sameName)).toBe("FACTION_NAME_TAKEN");
		expect(first.tag).toBe("BLU1");
	});

	test("reserved tags, bad names and colours outside the palette are refused", async () => {
		const owner = await makeUser();
		const statuses = await Promise.all(
			[
				{ color: "#3b82f6", emblem: "star", name: "Staff Team", tag: "admin" },
				{ color: "#3b82f6", emblem: "star", name: "Bad!Name", tag: "BAD1" },
				{ color: "#123456", emblem: "star", name: "Colour", tag: "COL1" },
			].map(async (body) => (await call("POST", "/", owner, { body })).status)
		);
		expect(statuses).toEqual([400, 400, 400]);
	});

	test("signed out is 401; a create without Idempotency-Key is refused", async () => {
		const body = {
			color: "#3b82f6",
			emblem: "star",
			name: "Nobody",
			tag: "NB1",
		};
		expect((await call("POST", "/", null, { body })).status).toBe(401);
		const user = await makeUser();
		const res = await call("POST", "/", user, { body, key: null });
		expect(res.status).toBe(400);
		expect(await errorCode(res)).toBe("IDEMPOTENCY_KEY_REQUIRED");
	});
});

describe("join, request, invite", () => {
	test("open faction: join at once; already in a faction is refused", async () => {
		const owner = await makeUser();
		const faction = await createFaction(owner);
		const player = await makeUser();
		const res = await call("POST", `/${faction.tag}/join`, player);
		expect(await res.json()).toEqual({ status: "joined" });
		const again = await call("POST", `/${faction.tag}/join`, player);
		expect(await errorCode(again)).toBe("ALREADY_MEMBER");
		const other = await createFaction(await makeUser());
		const second = await call("POST", `/${other.tag}/join`, player);
		expect(await errorCode(second)).toBe("ALREADY_IN_FACTION");
	});

	test("request faction: a request waits for an officer; members cannot answer it", async () => {
		const { faction, member, officer, owner } = await crew();
		await call("PATCH", `/${faction.tag}`, owner, {
			body: { joinMode: "request" },
		});
		const player = await makeUser();
		const res = await call("POST", `/${faction.tag}/join`, player);
		expect(await res.json()).toEqual({ status: "requested" });
		// A retry is not an error.
		expect(
			await (await call("POST", `/${faction.tag}/join`, player)).json()
		).toEqual({ status: "requested" });
		expect(
			await NotificationModel.countDocuments({ type: "faction.request" })
		).toBeGreaterThanOrEqual(2);

		const byMember = await call(
			"POST",
			`/${faction.tag}/requests/${player.id}/accept`,
			member
		);
		expect(byMember.status).toBe(403);
		expect(await errorCode(byMember)).toBe("FACTION_RANK_TOO_LOW");

		const byOfficer = await call(
			"POST",
			`/${faction.tag}/requests/${player.id}/accept`,
			officer
		);
		expect(byOfficer.status).toBe(200);
		expect(await rankOf(player)).toBe("member");
		expect(
			await FactionPendingModel.countDocuments({ userId: player.id })
		).toBe(0);
	});

	test("two requests at once do not pass the limit of open ones", async () => {
		const player = await makeUser();
		const expiresAt = new Date(Date.now() + 86_400_000);
		await FactionPendingModel.insertMany(
			Array.from({ length: FACTION_MAX_OPEN_REQUESTS - 1 }, () => ({
				expiresAt,
				factionId: new mongoose.Types.ObjectId(),
				kind: "request",
				steamId: player.steamId,
				userId: player.id,
			}))
		);
		const owners = [await makeUser(), await makeUser()];
		const two = await Promise.all(
			owners.map((owner) => createFaction(owner, { joinMode: "request" }))
		);
		const answers = await Promise.all(
			two.map(({ tag }) => call("POST", `/${tag}/join`, player))
		);
		expect(answers.map((res) => res.status).sort()).toEqual([200, 409]);
	});

	test("declined and withdrawn requests leave no row", async () => {
		const owner = await makeUser();
		const faction = await createFaction(owner, { joinMode: "request" });
		const a = await makeUser();
		const b = await makeUser();
		await call("POST", `/${faction.tag}/join`, a);
		await call("POST", `/${faction.tag}/join`, b);
		expect(
			(await call("POST", `/${faction.tag}/requests/${a.id}/decline`, owner))
				.status
		).toBe(200);
		expect((await call("DELETE", `/${faction.tag}/pending`, b)).status).toBe(
			200
		);
		expect(
			await FactionPendingModel.countDocuments({ factionId: faction.id })
		).toBe(0);
	});

	test("invite-only: refused without an invite, joined with one", async () => {
		const owner = await makeUser();
		const faction = await createFaction(owner, { joinMode: "invite" });
		const player = await makeUser();
		const refused = await call("POST", `/${faction.tag}/join`, player);
		expect(refused.status).toBe(403);
		expect(await errorCode(refused)).toBe("FACTION_INVITE_ONLY");

		const invite = await call("POST", `/${faction.tag}/invites`, owner, {
			body: { steamId: player.steamId },
		});
		expect(await invite.json()).toEqual({ status: "invited" });
		expect(
			await NotificationModel.countDocuments({
				recipientId: player.id,
				type: "faction.invite",
			})
		).toBe(1);
		const joined = await call("POST", `/${faction.tag}/join`, player);
		expect(await joined.json()).toEqual({ status: "joined" });
	});

	test("only officers and the owner invite; outsiders are not members", async () => {
		const { faction, member, officer } = await crew();
		const target = await makeUser();
		const outsider = await makeUser();
		const byMember = await call("POST", `/${faction.tag}/invites`, member, {
			body: { steamId: target.steamId },
		});
		expect(await errorCode(byMember)).toBe("FACTION_RANK_TOO_LOW");
		const byOutsider = await call("POST", `/${faction.tag}/invites`, outsider, {
			body: { steamId: target.steamId },
		});
		expect(byOutsider.status).toBe(403);
		expect(await errorCode(byOutsider)).toBe("NOT_A_MEMBER");
		const byOfficer = await call("POST", `/${faction.tag}/invites`, officer, {
			body: { steamId: target.steamId },
		});
		expect(await byOfficer.json()).toEqual({ status: "invited" });
		const revokeByMember = await call(
			"DELETE",
			`/${faction.tag}/invites/${target.id}`,
			member
		);
		expect(revokeByMember.status).toBe(403);
		const revoke = await call(
			"DELETE",
			`/${faction.tag}/invites/${target.id}`,
			officer
		);
		expect(revoke.status).toBe(200);
		expect(
			await FactionPendingModel.countDocuments({ userId: target.id })
		).toBe(0);
	});
});

describe("50-member cap", () => {
	test("a full faction refuses joins, requests and accepts", async () => {
		const owner = await makeUser();
		const open = await createFaction(owner);
		await FactionModel.updateOne(
			{ _id: open.id },
			{ $set: { memberCount: 50 } }
		);
		const player = await makeUser();
		const res = await call("POST", `/${open.tag}/join`, player);
		expect(res.status).toBe(409);
		expect(await errorCode(res)).toBe("FACTION_FULL");
		expect(await rankOf(player)).toBeNull();

		const owner2 = await makeUser();
		const req = await createFaction(owner2, { joinMode: "request" });
		await call("POST", `/${req.tag}/join`, player);
		await FactionModel.updateOne(
			{ _id: req.id },
			{ $set: { memberCount: 50 } }
		);
		const accept = await call(
			"POST",
			`/${req.tag}/requests/${player.id}/accept`,
			owner2
		);
		expect(await errorCode(accept)).toBe("FACTION_FULL");
		expect(await rankOf(player)).toBeNull();
	});

	test("concurrent joins never pass the cap", async () => {
		const owner = await makeUser();
		const faction = await createFaction(owner);
		await FactionModel.updateOne(
			{ _id: faction.id },
			{ $set: { memberCount: 48 } }
		);
		const players = await Promise.all([1, 2, 3, 4].map(() => makeUser()));
		const results = await Promise.all(
			players.map((p) => call("POST", `/${faction.tag}/join`, p))
		);
		const joined = results.filter((r) => r.status === 200).length;
		// Losers get FACTION_FULL (or a retryable 503 if write conflicts outlast
		// the retries); never a 51st member.
		expect(joined).toBeGreaterThanOrEqual(1);
		expect(joined).toBeLessThanOrEqual(2);
		const doc = await FactionModel.findById(faction.id).lean<{
			memberCount: number;
		}>();
		expect(doc?.memberCount).toBe(48 + joined);
		expect(
			await FactionMemberModel.countDocuments({ factionId: faction.id })
		).toBe(1 + joined);
	});
});

describe("settings and disband", () => {
	test("only the owner edits settings and disbands", async () => {
		const { faction, member, officer, owner } = await crew();
		const edit = await call("PATCH", `/${faction.tag}`, officer, {
			body: { description: "hi" },
		});
		expect(await errorCode(edit)).toBe("FACTION_RANK_TOO_LOW");
		const byOfficer = await call("DELETE", `/${faction.tag}`, officer);
		expect(await errorCode(byOfficer)).toBe("FACTION_RANK_TOO_LOW");
		const byMember = await call("DELETE", `/${faction.tag}`, member);
		expect(await errorCode(byMember)).toBe("FACTION_RANK_TOO_LOW");
		const pendingPlayer = await makeUser();
		await call("POST", `/${faction.tag}/invites`, owner, {
			body: { steamId: pendingPlayer.steamId },
		});
		const res = await call("DELETE", `/${faction.tag}`, owner);
		expect(res.status).toBe(200);
		expect(await FactionModel.exists({ _id: faction.id })).toBeNull();
		expect(
			await FactionMemberModel.countDocuments({ factionId: faction.id })
		).toBe(0);
		expect(
			await FactionPendingModel.countDocuments({ factionId: faction.id })
		).toBe(0);
		expect(
			await NotificationModel.countDocuments({
				recipientId: { $in: [officer.id, member.id] },
				type: "faction.disbanded",
			})
		).toBe(2);
	});

	test("a request or invite at the moment of a disband does not outlive it", async () => {
		for (const kind of ["request", "invite", "request", "invite"]) {
			// biome-ignore-start lint/performance/noAwaitInLoops: one faction after another
			const [owner, player] = await Promise.all([makeUser(), makeUser()]);
			const faction = await createFaction(owner, { joinMode: "request" });
			const [disbanded] = await Promise.all([
				call("DELETE", `/${faction.tag}`, owner),
				kind === "request"
					? call("POST", `/${faction.tag}/join`, player)
					: call("POST", `/${faction.tag}/invites`, owner, {
							body: { steamId: player.steamId },
						}),
			]);
			expect(disbanded.status).toBe(200);
			expect(
				await FactionPendingModel.countDocuments({ userId: player.id })
			).toBe(0);
			// biome-ignore-end lint/performance/noAwaitInLoops: one faction after another
		}
	});
});
