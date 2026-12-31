// A guild invite as a Discord DM (#717), through the real app: queued only for
// a linked player who turned it on, once per invite, stopped by unlinking, the
// setting or an answer, and answered with the DM's buttons.
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";

import { SERVER_TEST_DB_URL } from "../../testing/db";
import { bootBotApi, ID, TOKEN_HASHES } from "./test-helpers";
import type { InviteDmAnswer } from "./world-schemas";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";
process.env.DISCORD_BOT_API_TOKEN_SHA256 = TOKEN_HASHES;

const { AccountModel, call, linkDiscord, steamIds, userIds } =
	await bootBotApi();
const {
	GuildInviteLogModel,
	GuildMemberModel,
	GuildModel,
	GuildPendingModel,
	SupportRelayModel,
} = await import("@hype/db");
const { invitePlayer, revokeInvite } = await import("../guilds/invites");
const { claimRelays, RELAY_CLAIM_MS } = await import("../support/relays");
const { inviteDmText } = await import("./guild-invite-dm");

const owner = () => ({
	id: userIds.Bravo,
	name: "Bravo",
	steamId: steamIds.Bravo,
});
const invite = () => invitePlayer(owner(), "DMS", steamIds.Alpha);
const allow = (messageMe: boolean) =>
	AccountModel.updateOne(
		{ accountId: ID.alpha, providerId: "discord" },
		{ $set: { messageMe } }
	);
const queued = () => SupportRelayModel.countDocuments({});
const after = (claims: number) =>
	new Date(Date.now() + RELAY_CLAIM_MS * claims);

/** What the bot fetches now, as its API answers it. */
async function claim() {
	const { body, status } = await call("/relays/claim", { method: "POST" });
	expect(status).toBe(200);
	return (
		body as unknown as {
			relays: {
				guildInvite?: string;
				id: string;
				target: string;
				text: string;
			}[];
		}
	).relays;
}

async function press(invited: string, accept: boolean, discordId = ID.alpha) {
	const { body, status } = await call(`/guild/invites/${invited}/answer`, {
		body: { accept },
		discordId,
		method: "POST",
	});
	expect(status).toBe(200);
	return body as unknown as InviteDmAnswer;
}

/** Alpha allows messages, gets an invite, and the bot fetched it. */
async function sent(): Promise<string> {
	await allow(true);
	await invite();
	const [dm] = await claim();
	return dm?.guildInvite ?? "";
}

beforeAll(async () => {
	await Promise.all([
		GuildModel.init(),
		GuildPendingModel.init(),
		SupportRelayModel.init(),
	]);
});

beforeEach(async () => {
	await Promise.all([
		GuildInviteLogModel.deleteMany({}),
		GuildMemberModel.deleteMany({}),
		GuildModel.deleteMany({}),
		GuildPendingModel.deleteMany({}),
		SupportRelayModel.deleteMany({}),
		AccountModel.deleteMany({ accountId: ID.alpha, providerId: "discord" }),
	]);
	await linkDiscord(ID.alpha, userIds.Alpha);
	const guild = await GuildModel.create({
		color: "#3b82f6",
		description: "",
		emblem: "shield",
		memberCount: 1,
		name: "Dee *Emm*",
		nameKey: "deeemm",
		ownerId: userIds.Bravo,
		tag: "DMS",
	});
	await GuildMemberModel.create({
		guildId: guild._id,
		rank: "owner",
		steamId: steamIds.Bravo,
		userId: userIds.Bravo,
	});
});

describe("who gets a DM", () => {
	test("nobody before they turn it on, or without a linked Discord", async () => {
		await invite();
		expect(await queued()).toBe(0);
		await GuildPendingModel.deleteMany({});
		await allow(true);
		await AccountModel.deleteOne({
			accountId: ID.alpha,
			providerId: "discord",
		});
		await invite();
		expect(await queued()).toBe(0);
	});

	test("one DM per invite, naming guild and sender, also when it is repeated", async () => {
		await allow(true);
		await invite();
		await invite();
		const relays = await claim();
		const open = await GuildPendingModel.findOne({}).lean();
		expect(relays).toHaveLength(1);
		expect(relays[0]).toMatchObject({
			guildInvite: String(open?._id),
			target: ID.alpha,
		});
		expect(relays[0]?.text).toContain(
			"Bravo invited you to join the guild \\[DMS\\] Dee \\*Emm\\*."
		);
		await call(`/relays/${relays[0]?.id}`, {
			body: { sent: true },
			method: "POST",
		});
		await invite();
		expect(await claimRelays("discord", after(1.5))).toEqual([]);
	});

	test("a bot that stopped before its report repeats the DM only at once", async () => {
		await allow(true);
		await invite();
		const [dm] = await claim();
		// Soon after, Discord drops the repeat by its nonce (the row's id).
		const again = await claimRelays("discord", after(1.5));
		expect(again.map((r) => r.id)).toEqual([dm?.id ?? ""]);
		// The second claim holds two minutes; a bot back after ten is too late.
		expect(await claimRelays("discord", after(10))).toEqual([]);
		expect(await SupportRelayModel.countDocuments({ state: "failed" })).toBe(1);
	});

	test("an invite made while the bot is down still goes out", async () => {
		await allow(true);
		await invite();
		expect(await claimRelays("discord", after(60))).toHaveLength(1);
	});

	test("a fetch without a try costs none, but a second one counts", async () => {
		await allow(true);
		await invite();
		const release = async (id: string) =>
			(await call("/relays/release", { body: { ids: [id] }, method: "POST" }))
				.body as unknown;
		for (let round = 0; round < 4; round += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: one outage after another
			const [dm] = await claim();
			expect(await release(dm?.id ?? "")).toEqual({ released: 1 });
		}
		// Tried once and not reported: it may have arrived, so it counts from now.
		const [tried] = await claim();
		expect(await claimRelays("discord", after(1.5))).toHaveLength(1);
		expect(await release(tried?.id ?? "")).toEqual({ released: 0 });
		expect(await claim()).toEqual([]);
	});

	test("a player who blocks DMs is not tried again", async () => {
		await allow(true);
		await invite();
		const [dm] = await claim();
		await call(`/relays/${dm?.id}`, { body: { sent: false }, method: "POST" });
		expect(await claimRelays("discord", after(1.5))).toEqual([]);
	});

	test("a link in a name is not one in the message", () => {
		const text = inviteDmText(
			{ name: "[x](https://e.x)", tag: "FIX" },
			"@everyone [y](https://e.y)"
		);
		expect(text).not.toContain("](https://e.");
		expect(text).toContain("/guilds/FIX>");
	});

	test("a name's colour tags stay out of the message", () => {
		const guild = { name: "Fix", tag: "FIX" };
		expect(inviteDmText(guild, "<#ef8141>Ann")).toStartWith("Ann invited you");
		expect(inviteDmText(guild, "<#ef8141>")).toStartWith("A player invited");
	});
});

describe("a waiting DM is dropped", () => {
	test.each<[string, () => Promise<unknown>]>([
		["the setting is turned off", () => allow(false)],
		[
			"Discord is unlinked",
			() => call("/link", { discordId: ID.alpha, method: "DELETE" }),
		],
		[
			"the invite is withdrawn",
			() => revokeInvite(owner(), "DMS", userIds.Alpha),
		],
		[
			"the invite lapsed",
			() =>
				GuildPendingModel.updateMany(
					{},
					{ $set: { expiresAt: new Date(Date.now() - 1000) } }
				),
		],
	])("when %s", async (_name, stop) => {
		await allow(true);
		await invite();
		expect(await queued()).toBe(1);
		await stop();
		expect(await claim()).toEqual([]);
		// For good: turning it on again does not bring it back.
		await allow(true);
		expect(await SupportRelayModel.countDocuments({ state: "pending" })).toBe(
			0
		);
	});
});

describe("the buttons", () => {
	const member = () => GuildMemberModel.exists({ userId: userIds.Alpha });

	test("Accept joins, and a second press says it is no longer open", async () => {
		const id = await sent();
		expect(await press(id, true)).toEqual({
			message: "You joined [DMS] Dee *Emm*.",
			status: "joined",
		});
		expect(await member()).not.toBeNull();
		expect((await press(id, true)).status).toBe("gone");
	});

	test("a withdrawn or lapsed invite says so and changes nothing", async () => {
		const lapsed = await sent();
		await GuildPendingModel.updateMany(
			{},
			{ $set: { expiresAt: new Date(Date.now() - 1000) } }
		);
		const late = await press(lapsed, true);
		expect(late.status).toBe("gone");
		expect(late.message).toContain("lapsed");
		expect(await member()).toBeNull();
		await Promise.all([
			GuildInviteLogModel.deleteMany({}),
			GuildPendingModel.deleteMany({}),
			SupportRelayModel.deleteMany({}),
		]);
		const withdrawn = await sent();
		await revokeInvite(owner(), "DMS", userIds.Alpha);
		const answer = await press(withdrawn, true);
		expect(answer.status).toBe("gone");
		expect(answer.message).toContain("no longer open");
		expect(await member()).toBeNull();
	});

	test("Decline removes the invite and starts the guild's wait", async () => {
		const id = await sent();
		expect(await press(id, false)).toEqual({
			message: "You declined the invite from [DMS] Dee *Emm*.",
			status: "declined",
		});
		expect((await press(id, true)).status).toBe("gone");
		expect(await GuildPendingModel.countDocuments({})).toBe(0);
		expect(await GuildInviteLogModel.countDocuments({ kind: "declined" })).toBe(
			1
		);
		expect(await member()).toBeNull();
	});

	test("only the invited player's own Discord account can answer", async () => {
		const id = await sent();
		expect((await press(id, true, ID.hidden)).status).toBe("gone");
		expect((await press(id, true, ID.nobody)).status).toBe("not_linked");
		expect(await GuildPendingModel.countDocuments({})).toBe(1);
		expect(await GuildMemberModel.countDocuments({})).toBe(1);
	});

	test("a malformed invite or a missing Discord id is refused", async () => {
		const bad = await call("/guild/invites/nope/answer", {
			body: { accept: true },
			discordId: ID.alpha,
			method: "POST",
		});
		expect(bad.status).toBe(400);
		const nobody = await call(`/guild/invites/${userIds.Alpha}/answer`, {
			body: { accept: true },
			method: "POST",
		});
		expect(nobody.status).toBe(400);
	});
});
