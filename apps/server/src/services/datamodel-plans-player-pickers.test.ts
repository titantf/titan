// Query-plan guards for the gift recipient and guild invite searches: a typed
// name reads only the players it can mean. Both looked for names that contain
// it, which read every player when few or none matched.
import { describe, expect, test } from "bun:test";
import { GuildMemberModel, GuildModel } from "@hype/db";

import { readsOn } from "../testing/plan-checks";
import { profileReads } from "../testing/profiler";
import { searchRecipients } from "./commerce/recipient-suggestions";
import { N, oid, setupPlanDatabase } from "./datamodel-plans.fixtures";
import { searchGuildInvitees } from "./guilds/invite-search";

setupPlanDatabase("player_pickers", ["profiles"]);

const steamIdOf = (i: number) => String(76_561_198_100_000_000n + BigInt(i));

/** Runs `fn`; its reads of the players stay inside an index range. */
async function expectFewPlayersRead(fn: () => Promise<unknown>) {
	const { ops } = await profileReads(
		fn,
		{ op: "query" },
		(found) => readsOn(found, "profiles").length > 0
	);
	const reads = readsOn(ops, "profiles");
	expect(reads.length).toBeGreaterThan(0);
	for (const op of reads) {
		expect(op.planSummary ?? "").not.toContain("COLLSCAN");
		expect(op.keysExamined ?? 0).toBeLessThanOrEqual(50);
		expect(op.docsExamined ?? 0).toBeLessThanOrEqual(20);
	}
}

describe("player pickers read only the players a typed name can mean", () => {
	test("gift recipients", async () => {
		await expectFewPlayersRead(async () => {
			expect(await searchRecipients(`P${N - 1}`)).toHaveLength(1);
			expect(await searchRecipients("nobody has this name")).toEqual([]);
		});
		// A SteamID finds its player; two letters find nobody.
		const byId = await searchRecipients(steamIdOf(N - 1));
		expect(byId).toHaveLength(1);
		expect(byId).toEqual(await searchRecipients(`p${N - 1}`));
		expect(await searchRecipients("p2")).toEqual([]);
	});

	test("guild invites", async () => {
		const guildId = oid();
		const ownerId = oid();
		await GuildModel.collection.insertOne({ _id: guildId, tag: "PICK" });
		await GuildMemberModel.collection.insertOne({
			guildId,
			rank: "owner",
			userId: ownerId,
		});
		const owner = {
			id: String(ownerId),
			name: "Owner",
			steamId: "76561198000000001",
		};
		await expectFewPlayersRead(async () => {
			const found = await searchGuildInvitees(owner, "PICK", `P${N - 1}`);
			expect(found.items.map((i) => i.steamId)).toEqual([steamIdOf(N - 1)]);
			const none = await searchGuildInvitees(owner, "PICK", "no such name");
			expect(none.items).toEqual([]);
		});
	});
});
