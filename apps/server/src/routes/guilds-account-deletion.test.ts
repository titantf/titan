// Deleting the account of a guild member gives their seat back: the guild's
// member count sizes its weekly goals and says whether somebody can join.
import { describe, expect, test } from "bun:test";

import { crew, db, rankOf, registerGuildTestDb } from "./guilds-test-kit";

const { eraseAccount } = await import("../services/core/account-data/delete");
const { leaveGuildForDeletion } = await import(
	"../services/guilds/account-deletion"
);

const { GuildMemberModel, GuildModel, mongoose } = db;

registerGuildTestDb();

const oid = (id: string) => new mongoose.Types.ObjectId(id);

const seatsTaken = async (guildId: string) => ({
	counted: (await GuildModel.findById(guildId).lean())?.memberCount,
	rows: await GuildMemberModel.countDocuments({ guildId: oid(guildId) }),
});

describe("deleting the account of a guild member", () => {
	test("gives the seat back, once", async () => {
		const { guild, member, officer } = await crew();
		expect(await seatsTaken(guild.id)).toEqual({ counted: 3, rows: 3 });
		for (const [user, left] of [
			[member, 2],
			[officer, 1],
		] as const) {
			const subject = { steamId: user.steamId, userId: oid(user.id) };
			// biome-ignore lint/performance/noAwaitInLoops: one account after another
			expect((await eraseAccount(subject)).failed).toEqual([]);
			expect(await seatsTaken(guild.id)).toEqual({ counted: left, rows: left });
			// A run that is repeated finds nobody to take out.
			await leaveGuildForDeletion(oid(user.id));
			expect(await seatsTaken(guild.id)).toEqual({ counted: left, rows: left });
		}
	});

	test("leaves an owner and a player without a guild alone", async () => {
		const { guild, owner } = await crew();
		await leaveGuildForDeletion(oid(owner.id));
		await leaveGuildForDeletion(new mongoose.Types.ObjectId());
		expect(await rankOf(owner)).toBe("owner");
		expect(await seatsTaken(guild.id)).toEqual({ counted: 3, rows: 3 });
	});
});
