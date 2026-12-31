// Privacy rules of the Discord bot API (/api/discord/bot/link*), through the
// real app and a test database:
// - sharing is opt-in: someone else sees the player behind a Discord account
//   only after its owner turned sharing on, and it is off by default;
// - a private profile answers not_found to everyone but its owner;
// - the request log never holds a Discord id, also not for unlink;
// - unlinking removes the sharing choice with the link, and the messages that
//   wait for that Discord account.
import { describe, expect, test } from "bun:test";

import { SERVER_TEST_DB_URL } from "../../testing/db";
import {
	BASE,
	bootBotApi,
	type CallOptions,
	ID,
	NOT_FOUND,
	TOKEN_HASHES,
} from "./test-helpers";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";
process.env.DISCORD_BOT_API_TOKEN_SHA256 = TOKEN_HASHES;

const {
	AccountModel,
	call,
	discordLink,
	eventFor,
	linkDiscord,
	steamIds,
	userIds,
} = await bootBotApi();
const { BanModel, SupportRelayModel } = await import("@hype/db");

const putSharing = (body: unknown, discordId?: string) =>
	call("/link/sharing", { body, discordId, method: "PUT" });

describe("links: sharing is opt-in", () => {
	test("sharing off (the default): the link answers not_found to others, exactly like no link", async () => {
		// Alpha is linked and never chose anything.
		expect((await discordLink(ID.alpha))?.shareRank).toBeUndefined();
		const linkedOff = await call("/link", { discordId: ID.alpha });
		const noLink = await call("/link", { discordId: ID.nobody });
		expect(linkedOff.status).toBe(200);
		expect(linkedOff.body).toEqual(NOT_FOUND);
		expect(linkedOff.body).toEqual(noLink.body);
		expect(linkedOff.status).toBe(noLink.status);
		expect(
			(await call("/link?self=false", { discordId: ID.alpha })).body
		).toEqual(NOT_FOUND);
		// Nothing of the player leaves the API.
		const raw = JSON.stringify(linkedOff.body);
		expect(raw).not.toContain("Alpha");
		expect(raw).not.toContain(steamIds.Alpha);

		// The owner still gets their own card.
		const own = await call("/link?self=true", { discordId: ID.alpha });
		expect(own.body.status).toBe("ok");
		expect(own.body.player?.steamId).toBe(steamIds.Alpha);
		// The setting reads as off.
		expect((await call("/link/sharing", { discordId: ID.alpha })).body).toEqual(
			{ linked: true, shared: false }
		);
	});

	test("sharing on: the link resolves to its player for others", async () => {
		const res = await call("/link", { discordId: ID.bravo });
		expect(res.body.status).toBe("ok");
		expect(res.body.player?.steamId).toBe(steamIds.Bravo);
		expect(res.body.player?.name).toBe("Bravo");
		expect((await call("/link/sharing", { discordId: ID.bravo })).body).toEqual(
			{ linked: true, shared: true }
		);
	});

	test("PUT /link/sharing turns it on and off again, and a repeat changes nothing", async () => {
		const on = await putSharing({ shared: true }, ID.alpha);
		expect(on.status).toBe(200);
		expect(on.body).toEqual({ linked: true, shared: true });
		expect((await putSharing({ shared: true }, ID.alpha)).body).toEqual({
			linked: true,
			shared: true,
		});
		expect((await discordLink(ID.alpha))?.shareRank).toBe(true);
		const seen = await call("/link", { discordId: ID.alpha });
		expect(seen.body.status).toBe("ok");
		expect(seen.body.player?.steamId).toBe(steamIds.Alpha);

		const off = await putSharing({ shared: false }, ID.alpha);
		expect(off.body).toEqual({ linked: true, shared: false });
		expect((await putSharing({ shared: false }, ID.alpha)).body).toEqual({
			linked: true,
			shared: false,
		});
		expect((await discordLink(ID.alpha))?.shareRank).toBe(false);
		expect((await call("/link", { discordId: ID.alpha })).body).toEqual(
			NOT_FOUND
		);

		// Only that one Discord link changed.
		expect((await discordLink(ID.bravo))?.shareRank).toBe(true);
		expect(
			await AccountModel.countDocuments({
				providerId: "steam",
				shareRank: { $exists: true },
			})
		).toBe(0);
	});

	test("the newest choice counts for chat: sharing clears the switch for chat alone", async () => {
		const chat = { accountId: ID.alpha, providerId: "discord" };
		for (const shared of [true, false]) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential by design
			await AccountModel.updateOne(chat, { $set: { showInChat: !shared } });
			await putSharing({ shared }, ID.alpha);
			const link = await discordLink(ID.alpha);
			expect(link?.shareRank).toBe(shared);
			expect(link?.showInChat).toBeUndefined();
		}
		// Shown in chat never opens the lookups.
		await AccountModel.updateOne(chat, { $set: { showInChat: true } });
		expect((await call("/link", { discordId: ID.alpha })).body).toEqual(
			NOT_FOUND
		);
		await AccountModel.updateOne(chat, { $unset: { showInChat: 1 } });
	});

	test("without a link nothing is stored; a bad body or id is a 400 and changes nothing", async () => {
		const accounts = await AccountModel.countDocuments({});
		expect((await putSharing({ shared: true }, ID.nobody)).body).toEqual({
			linked: false,
			shared: false,
		});
		expect(await discordLink(ID.nobody)).toBeNull();
		// A Steam id in the Discord slot must not reach a Steam account row.
		expect((await putSharing({ shared: true }, steamIds.Alpha)).body).toEqual({
			linked: false,
			shared: false,
		});
		expect(await AccountModel.countDocuments({})).toBe(accounts);
		expect(await AccountModel.countDocuments({ shareRank: true })).toBe(2);
		expect(
			(await call("/link/sharing", { discordId: ID.nobody })).body
		).toEqual({ linked: false, shared: false });

		for (const body of [
			{},
			{ shared: "true" },
			{ shared: 1 },
			{ shared: null },
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential by design
			expect((await putSharing(body, ID.alpha)).status).toBe(400);
		}
		expect((await putSharing({ shared: true })).status).toBe(400);
		expect((await putSharing({ shared: true }, "abc")).status).toBe(400);
		expect((await putSharing({ shared: true }, "1")).status).toBe(400);
		expect((await discordLink(ID.alpha))?.shareRank).toBe(false);
	});

	test("the Discord id is read from the header only; a missing or malformed one is a 400", async () => {
		expect((await call("/link")).status).toBe(400);
		expect((await call("/link", { discordId: "abc" })).status).toBe(400);
		expect((await call("/link", { discordId: "1" })).status).toBe(400);
		expect((await call("/link/sharing")).status).toBe(400);
		expect((await call("/link", { method: "DELETE" })).status).toBe(400);
		// The id is not taken from the query, and the old path with the id is gone.
		expect((await call(`/link?discordId=${ID.bravo}`)).status).toBe(400);
		expect((await call(`/links/${ID.bravo}`)).status).toBe(404);
		expect(
			(await call(`/links/${ID.bravo}`, { method: "DELETE" })).status
		).toBe(404);
		expect(await discordLink(ID.bravo)).not.toBeNull();
	});
});

describe("private profiles", () => {
	test("someone else's private profile answers not_found, exactly like a user that does not exist", async () => {
		// Hidden turned sharing on, but the profile is private.
		expect((await discordLink(ID.hidden))?.shareRank).toBe(true);
		const noLink = await call("/link", { discordId: ID.nobody });
		for (const path of ["/link", "/link?self=false"]) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential by design
			const res = await call(path, { discordId: ID.hidden });
			expect(res.status).toBe(noLink.status);
			expect(res.body).toEqual(noLink.body);
			expect(res.body).toEqual(NOT_FOUND);
		}

		const noPlayer = await call("/players?q=nobody-here");
		for (const q of ["Hidden", steamIds.Hidden]) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential by design
			const res = await call(`/players?q=${q}`);
			expect(res.status).toBe(noPlayer.status);
			expect(res.body).toEqual(noPlayer.body);
			expect(res.body).toEqual(NOT_FOUND);
			expect(JSON.stringify(res.body)).not.toContain("private");
		}
	});

	test("the owner still gets their own card, marked private", async () => {
		const own = await call("/link?self=true", { discordId: ID.hidden });
		expect(own.body.status).toBe("ok");
		expect(own.body.player?.private).toBe(true);
		expect(own.body.player?.name).toBe("Hidden");
	});
});

describe("request log", () => {
	test("the capture sees what the log holds: a path with an id in it shows the id", async () => {
		const res = await call(`/links/${ID.nobody}`, {
			requestId: "discord-log-control-1",
		});
		expect(res.status).toBe(404);
		const event = await eventFor("discord-log-control-1");
		expect(event.path).toBe(`${BASE}/links/${ID.nobody}`);
		expect(JSON.stringify(event)).toContain(ID.nobody);
	});

	test("link, sharing and unlink calls leave no Discord id in the log", async () => {
		// A throwaway link, so the unlink below really removes something.
		const logged = "100000000000000042";
		await linkDiscord(logged, userIds.Alpha);
		const calls: [requestId: string, path: string, opts: CallOptions][] = [
			["discord-log-link-1", "/link", {}],
			["discord-log-self-1", "/link?self=true", {}],
			["discord-log-sharing-1", "/link/sharing", {}],
			[
				"discord-log-put-1",
				"/link/sharing",
				{ body: { shared: true }, method: "PUT" },
			],
			["discord-log-unlink-1", "/link", { method: "DELETE" }],
			["discord-log-unlink-2", "/link", { method: "DELETE" }],
		];
		for (const [requestId, path, opts] of calls) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential by design
			const res = await call(path, { ...opts, discordId: logged, requestId });
			expect(res.status).toBe(200);
			const event = await eventFor(requestId);
			expect(event.path).toBe(`${BASE}${path.split("?")[0]}`);
			expect(JSON.stringify(event)).not.toContain(logged);
		}

		// The unlink entry says what happened and nothing about whom.
		const removed = await eventFor("discord-log-unlink-1");
		expect(removed.discord).toEqual({ unlink: { removed: true } });
		const again = await eventFor("discord-log-unlink-2");
		expect(again.discord).toEqual({ unlink: { removed: false } });
		const put = await eventFor("discord-log-put-1");
		expect(put.discord).toEqual({ sharing: { linked: true, shared: true } });
		expect(await discordLink(logged)).toBeNull();

		// A refused call (bad token) does not log the id either.
		const refused = await call("/link", {
			discordId: logged,
			method: "DELETE",
			requestId: "discord-log-refused-1",
			token: "x".repeat(40),
		});
		expect(refused.status).toBe(401);
		expect(
			JSON.stringify(await eventFor("discord-log-refused-1"))
		).not.toContain(logged);
	});
});

describe("unlink", () => {
	test("a banned player keeps the link until the ban is over", async () => {
		const ban = await BanModel.create({
			permanent: true,
			reason: "Aimbot",
			steamId: steamIds.Bravo,
		});
		const kept = await call("/link", { discordId: ID.bravo, method: "DELETE" });
		expect(kept.status).toBe(403);
		expect(kept.body.error?.code).toBe("BANNED");
		expect(await discordLink(ID.bravo)).not.toBeNull();
		// The next test unlinks Bravo, so without the ban it works again.
		await BanModel.deleteOne({ _id: ban._id });
	});

	test("DELETE removes only that Discord link and never the Steam account", async () => {
		await SupportRelayModel.create(
			[ID.alpha, ID.bravo].map((target) => ({
				channel: "discord" as const,
				target,
				text: "Staff replied",
				ticketNumber: 1,
			}))
		);
		const gone = await call("/link", { discordId: ID.bravo, method: "DELETE" });
		expect(gone.body).toEqual({ removed: true });
		expect(await discordLink(ID.bravo)).toBeNull();
		expect(await discordLink(ID.alpha)).not.toBeNull();
		// What waited for Bravo goes with the link; Alpha still gets theirs.
		expect(await SupportRelayModel.distinct("target")).toEqual([ID.alpha]);
		expect(await AccountModel.countDocuments({ providerId: "steam" })).toBe(3);

		const again = await call("/link", {
			discordId: ID.bravo,
			method: "DELETE",
		});
		expect(again.body).toEqual({ removed: false });
		expect((await call("/link", { discordId: ID.bravo })).body).toEqual(
			NOT_FOUND
		);

		// A Steam id in the Discord slot must not match a Steam account row.
		const steam = await call("/link", {
			discordId: steamIds.Alpha,
			method: "DELETE",
		});
		expect(steam.body).toEqual({ removed: false });
		expect(await AccountModel.countDocuments({ providerId: "steam" })).toBe(3);
	});

	test("the sharing choice goes with the link: linking again starts with sharing off", async () => {
		// Bravo shared, then unlinked (above). The website links the account again.
		await linkDiscord(ID.bravo, userIds.Bravo);
		expect((await call("/link/sharing", { discordId: ID.bravo })).body).toEqual(
			{ linked: true, shared: false }
		);
		expect((await call("/link", { discordId: ID.bravo })).body).toEqual(
			NOT_FOUND
		);
		expect(
			(await call("/link?self=true", { discordId: ID.bravo })).body.status
		).toBe("ok");
	});
});
