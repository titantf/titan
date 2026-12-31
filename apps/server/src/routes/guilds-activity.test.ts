// The guild log over HTTP (issue #688): what each reader sees, the order and
// the paging, lines for members who joined before the log existed, and the
// rare drops of members (with their privacy).
import { describe, expect, test } from "bun:test";
import type { GuildActivity } from "@hype/contracts/guild-social";
import { withTransaction } from "@hype/db/lib/tx";

import type { ItemCause } from "../services/inventory/item-history";
import {
	call,
	createGuild,
	crew,
	db,
	makeUser,
	registerGuildTestDb,
	type TestUser,
} from "./guilds-test-kit";

const {
	GuildEventModel,
	GuildMemberModel,
	InventoryItemModel,
	ProfileModel,
	StoreItemModel,
} = db;
const { logGuildEvent } = await import("../services/guilds/events");
const { recordDrops } = await import("../services/inventory/item-drops");
const { profiledReads } = await import("../testing/plan-checks");

registerGuildTestDb();

const log = async (
	tag: string,
	user: TestUser | null,
	query = ""
): Promise<GuildActivity> => {
	const res = await call("GET", `/${tag}/activity${query}`, user);
	expect(res.status).toBe(200);
	return (await res.json()) as GuildActivity;
};

const kinds = (page: GuildActivity) => page.items.map((i) => i.kind);

/** Hand `user` an item by luck, the way every grant records it. */
async function drop(
	user: TestUser,
	quality: string,
	origin: ItemCause["origin"] = "drop",
	copy?: { level: number; serial: number; wrap?: { at: Date; by: string } }
): Promise<void> {
	const item = await StoreItemModel.create({
		name: `Hat ${quality}`,
		price: 100,
		quality,
		type: "hat",
	});
	if (copy) {
		await InventoryItemModel.create({
			itemId: item._id,
			steamId: user.steamId,
			userId: user.id,
			...copy,
		});
	}
	await withTransaction((session) =>
		recordDrops(
			[
				{
					itemId: item._id,
					quantity: 1,
					serials: copy ? [copy.serial] : [],
					steamId: user.steamId,
					userId: user.id,
				},
			],
			{ origin },
			session
		)
	);
}

describe("the guild log", () => {
	test("founding, joins, ranks, kicks and leaves, newest first", async () => {
		const { guild, member, officer, owner } = await crew();
		await call("DELETE", `/${guild.tag}/members/${member.id}`, officer);
		await call("POST", `/${guild.tag}/leave`, officer);

		const page = await log(guild.tag, null);
		expect(kinds(page)).toEqual([
			"left",
			"kicked",
			"promoted",
			"joined",
			"joined",
			"founded",
		]);
		const [left, kicked, promoted] = page.items;
		expect(left?.player?.userId).toBe(officer.id);
		expect(kicked?.player?.userId).toBe(member.id);
		expect(kicked?.by?.userId).toBe(officer.id);
		expect(promoted?.by?.userId).toBe(owner.id);
		expect(page.nextCursor).toBeNull();
	});

	test("contract lines are for members only", async () => {
		const { guild, member } = await crew();
		await logGuildEvent(guild.id, "contract_done", {
			contract: "Cart Pushers",
			medal: "gold",
		});
		const own = await log(guild.tag, member);
		expect(own.items[0]).toMatchObject({
			contract: "Cart Pushers",
			kind: "contract_done",
			medal: "gold",
			player: null,
		});
		const readers = [null, await makeUser()];
		const others = await Promise.all(readers.map((r) => log(guild.tag, r)));
		for (const seen of others) {
			expect(kinds(seen)).not.toContain("contract_done");
		}
	});

	test("pages by cursor without a gap or a repeat", async () => {
		const { guild } = await crew();
		const all = (await log(guild.tag, null)).items.map((i) => i.id);
		const seen: string[] = [];
		let cursor: string | null = null;
		do {
			const query: string = cursor ? `?limit=2&cursor=${cursor}` : "?limit=2";
			// biome-ignore lint/performance/noAwaitInLoops: each page needs the last cursor
			const page = await log(guild.tag, null, query);
			expect(page.items.length).toBeLessThanOrEqual(2);
			seen.push(...page.items.map((i) => i.id));
			cursor = page.nextCursor;
		} while (cursor);
		expect(seen).toEqual(all);
	});

	test("members from before the log get their real join date, once", async () => {
		const { guild, member, owner } = await crew();
		await GuildEventModel.deleteMany({ guildId: guild.id });
		const joinedAt = new Date("2026-11-03T10:20:30.000Z");
		await GuildMemberModel.updateOne({ userId: owner.id }, { joinedAt });

		await Promise.all([log(guild.tag, null), log(guild.tag, null)]);
		const page = await log(guild.tag, null);
		expect(page.items).toHaveLength(3);
		expect(page.items.at(-1)).toMatchObject({
			at: joinedAt.toISOString(),
			kind: "founded",
		});
		expect(page.items.map((i) => i.player?.userId)).toContain(member.id);
	});

	test("asks an index who has a join line, not the whole log (#1459)", async () => {
		const { guild, member } = await crew();
		await GuildEventModel.createIndexes();
		await GuildEventModel.insertMany(
			Array.from({ length: 300 }, () => ({
				guildId: guild.id,
				kind: "promoted",
				userId: member.id,
			}))
		);
		const ops = await profiledReads(() => log(guild.tag, null, "?limit=2"));
		// The other such read asks who has a drop line.
		const asked = ops.filter(
			(op) =>
				op.command?.distinct === "guild_events" &&
				op.command.query?.kind !== "drop"
		);
		expect(asked).toHaveLength(1);
		expect(asked[0]?.planSummary).toContain("guildId: 1, kind: 1, userId: 1");
		expect(asked[0]?.docsExamined ?? 0).toBeLessThanOrEqual(3);
	});

	test("an unknown guild is 404 and a bad cursor 400", async () => {
		const owner = await makeUser();
		const guild = await createGuild(owner);
		expect((await call("GET", "/ZZZZZ/activity", null)).status).toBe(404);
		expect(
			(await call("GET", `/${guild.tag}/activity?cursor=x`, null)).status
		).toBe(400);
	});
});

describe("rare drops of members", () => {
	test("Legendary and better is logged, less rare and other ways are not", async () => {
		const { guild, member } = await crew();
		await drop(member, "Epic");
		await drop(member, "Titanium", "staff");
		await drop(member, "Legendary");
		await drop(member, "Mythic", "chest");
		await drop(await makeUser(), "Titanium");

		const drops = (await log(guild.tag, null)).items.filter(
			(i) => i.kind === "drop"
		);
		expect(drops.map((i) => [i.drop?.how, i.drop?.item.quality])).toEqual([
			["unbox", "Mythic"],
			["drop", "Legendary"],
		]);
		expect(drops[0]?.player?.userId).toBe(member.id);
	});

	test("a line shows the copy that was found, and no copy that is a present now", async () => {
		const { guild, member, owner } = await crew();
		await drop(member, "Legendary", "drop", { level: 42, serial: 7001 });
		await drop(member, "Mythic", "drop", {
			level: 7,
			serial: 7002,
			wrap: { at: new Date(), by: owner.id },
		});
		const [wrapped, open] = (await log(guild.tag, null)).items;
		expect(open?.drop?.item).toMatchObject({ level: 42, serial: 7001 });
		expect(wrapped?.drop?.item.name).toBe("Hat Mythic");
		expect(wrapped?.drop?.item).not.toHaveProperty("level");
		expect(wrapped?.drop?.item).not.toHaveProperty("wrap");
	});

	test("a private inventory keeps its finds out of the log", async () => {
		const { guild, member } = await crew();
		await drop(member, "Legendary");
		await ProfileModel.updateOne(
			{ userId: member.id },
			{ "settings.privateInventory": true }
		);
		expect(kinds(await log(guild.tag, null))).not.toContain("drop");
	});

	test("hidden finds on top do not leave a page short or empty", async () => {
		const { guild, member, officer } = await crew();
		await drop(officer, "Titanium");
		await drop(member, "Legendary");
		await drop(member, "Mythic");
		await ProfileModel.updateOne(
			{ userId: member.id },
			{ "settings.privateInventory": true }
		);

		const first = await log(guild.tag, null, "?limit=2");
		expect(kinds(first)).toEqual(["drop", "promoted"]);
		expect(first.items[0]?.player?.userId).toBe(officer.id);
		const rest = await log(
			guild.tag,
			null,
			`?limit=10&cursor=${first.nextCursor}`
		);
		expect(kinds(rest)).toEqual(["joined", "joined", "founded"]);
		expect(rest.nextCursor).toBeNull();
	});
});

test("a disbanded guild takes its log with it", async () => {
	const { guild, owner } = await crew();
	expect((await call("DELETE", `/${guild.tag}`, owner)).status).toBe(200);
	expect(await GuildEventModel.countDocuments({ guildId: guild.id })).toBe(0);
});
