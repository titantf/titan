// /api/factions and the block rule (#216): an officer cannot invite a player
// when either of them blocked the other, and an officer who blocked a player
// is not told about that player's join request.
import { describe, expect, test } from "bun:test";
import {
	call,
	createFaction,
	crew,
	errorCode,
	FactionPendingModel,
	makeUser,
	NotificationModel,
	rankOf,
	type TestUser,
} from "./factions-test-kit";

const { BlockModel } = await import("@hype/db");

const block = (blocker: TestUser, blocked: TestUser) =>
	BlockModel.create({ blockedId: blocked.id, blockerId: blocker.id });

const invite = (tag: string, by: TestUser, player: TestUser) =>
	call("POST", `/${tag}/invites`, by, { body: { steamId: player.steamId } });

const told = (recipient: TestUser, type: string) =>
	NotificationModel.countDocuments({ recipientId: recipient.id, type });

describe("faction invites and blocks", () => {
	test("a player who blocked the officer gets no invite", async () => {
		const { faction, officer, owner } = await crew();
		const player = await makeUser();
		await block(player, officer);

		const res = await invite(faction.tag, officer, player);
		expect(res.status).toBe(403);
		expect(await errorCode(res)).toBe("BLOCKED");
		expect(await FactionPendingModel.exists({ userId: player.id })).toBeNull();
		expect(await told(player, "faction.invite")).toBe(0);

		// The block is between two players: the owner may still invite.
		expect((await invite(faction.tag, owner, player)).status).toBe(200);
		expect(await told(player, "faction.invite")).toBe(1);
	});

	test("an officer cannot invite a player they blocked", async () => {
		const { faction, officer } = await crew();
		const player = await makeUser();
		await block(officer, player);

		const res = await invite(faction.tag, officer, player);
		expect(res.status).toBe(403);
		expect(await errorCode(res)).toBe("BLOCKED");
		expect(await FactionPendingModel.exists({ userId: player.id })).toBeNull();
	});
});

describe("faction join requests and blocks", () => {
	test("an officer who blocked the player is not told, the others are", async () => {
		const { faction, officer, owner } = await crew();
		await call("PATCH", `/${faction.tag}`, owner, {
			body: { joinMode: "request" },
		});
		const player = await makeUser();
		await block(officer, player);

		const res = await call("POST", `/${faction.tag}/join`, player);
		expect(res.status).toBe(200);
		expect(await res.json()).toEqual({ status: "requested" });
		expect(await told(owner, "faction.request")).toBe(1);
		expect(await told(officer, "faction.request")).toBe(0);
	});

	test("the request is still filed when nobody is left to tell", async () => {
		const owner = await makeUser();
		const faction = await createFaction(owner, { joinMode: "request" });
		const player = await makeUser();
		await block(owner, player);

		const res = await call("POST", `/${faction.tag}/join`, player);
		expect(res.status).toBe(200);
		expect(await told(owner, "faction.request")).toBe(0);

		// Inviting a player who asked accepts the request, block or not.
		const accepted = await invite(faction.tag, owner, player);
		expect(await accepted.json()).toEqual({ status: "joined" });
		expect(await rankOf(player)).toBe("member");
	});
});
