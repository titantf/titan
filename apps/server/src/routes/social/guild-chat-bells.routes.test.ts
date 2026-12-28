// The notifications about a guild's chat end when a player is no longer in the
// guild, so the chat of their next guild rings again (#4316).
import { describe, expect, setDefaultTimeout, test } from "bun:test";
import { NotificationModel } from "@hype/db";

import {
	guildActor,
	guildOf,
	joinGuild,
	type Player,
	player,
	say,
	withTestDatabase,
} from "./group-chats-test-kit";

const { disbandGuild, kickMember, leaveGuild } = await import(
	"../../services/guilds/ranks"
);

setDefaultTimeout(60_000);
withTestDatabase();

/** Unread notifications about the chat of a player's guild. */
const bells = (who: Player) =>
	NotificationModel.countDocuments({
		"payload.href": "/messages/guild",
		read: false,
		recipientId: who.userId,
		type: { $in: ["social.group_message", "social.group_mention"] },
	});

/** A guild whose owner just wrote to `member` and `other`. */
async function rungGuild() {
	const [owner, member, other] = await Promise.all([
		player(),
		player(),
		player(),
	]);
	const guild = await guildOf(owner);
	await joinGuild(guild.tag, member);
	await joinGuild(guild.tag, other);
	await say(owner, "guild", "hello");
	expect(await bells(member)).toBe(1);
	expect(await bells(other)).toBe(1);
	return { member, other, owner, tag: guild.tag };
}

/** `who` joins another guild, whose owner writes in its chat. */
async function nextGuildWrites(who: Player) {
	const owner = await player();
	const guild = await guildOf(owner);
	await joinGuild(guild.tag, who);
	await say(owner, "guild", "welcome");
}

describe("the bells of a guild chat", () => {
	test("end for the player who is removed, and the next guild rings", async () => {
		const { member, other, owner, tag } = await rungGuild();
		await kickMember(guildActor(owner), tag, member.id);
		expect(await bells(member)).toBe(0);
		expect(await bells(other)).toBe(1);
		await nextGuildWrites(member);
		expect(await bells(member)).toBe(1);
	});

	test("end for the player who leaves", async () => {
		const { member, other, tag } = await rungGuild();
		await leaveGuild(guildActor(member), tag);
		expect(await bells(member)).toBe(0);
		expect(await bells(other)).toBe(1);
	});

	test("end for everybody when the guild is disbanded", async () => {
		const { member, other, owner, tag } = await rungGuild();
		await disbandGuild(guildActor(owner), tag);
		expect(await bells(member)).toBe(0);
		expect(await bells(other)).toBe(0);
		await nextGuildWrites(other);
		expect(await bells(other)).toBe(1);
	});
});
