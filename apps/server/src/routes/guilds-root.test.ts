// HTTP tests for /api/guilds, root in a guild of somebody else
// (titantf/titan#5077): the owner's tools and the members' reads at the normal
// address, with root's own name in the guild log and the staff log. Admins,
// mods, other players and visitors are refused as before.
import { describe, expect, test } from "bun:test";
import type { GuildDetail } from "@hype/contracts/guilds";

import {
	call,
	createGuild,
	crew,
	db,
	errorCode,
	makeUser,
	rankOf,
	registerGuildTestDb,
	type TestUser,
} from "./guilds-test-kit";

const { GuildEventModel, GuildModel, GuildPendingModel, ServerLogModel } = db;

registerGuildTestDb();

const staffLog = async (user: TestUser) =>
	(
		await ServerLogModel.find({ actorId: user.id })
			.sort({ _id: 1 })
			.lean<{ message: string }[]>()
	).map(({ message }) => message);

const detailFor = async (tag: string, user: TestUser | null) =>
	(await (await call("GET", `/${tag}`, user)).json()) as GuildDetail;

/** A guild with one open invite and one open request. */
async function withPending() {
	const { guild, member, officer, owner } = await crew();
	const invited = await makeUser();
	const asking = await makeUser();
	const invite = await call("POST", `/${guild.tag}/invites`, owner, {
		body: { steamId: invited.steamId },
	});
	expect(invite.status).toBe(200);
	await GuildModel.updateOne(
		{ _id: guild.id },
		{ $set: { joinMode: "request" } }
	);
	expect((await call("POST", `/${guild.tag}/join`, asking)).status).toBe(200);
	return { asking, guild, invited, member, officer, owner };
}

describe("root in a guild of somebody else", () => {
	test("sees the settings, open invites and requests; nobody else does", async () => {
		const { guild, owner } = await withPending();
		const root = await detailFor(guild.tag, await makeUser({ role: "root" }));
		expect(root.viewer).toMatchObject({ rank: null, staff: { manage: true } });
		expect(root.pending?.invites).toHaveLength(1);
		expect(root.pending?.requests).toHaveLength(1);
		const others = [
			await makeUser({ role: "admin" }),
			await makeUser({ role: "mod" }),
			await makeUser(),
			null,
		];
		const views = await Promise.all(
			others.map((user) => detailFor(guild.tag, user))
		);
		for (const seen of views) {
			expect(seen.viewer.staff.manage).toBe(false);
			expect(seen.pending).toBeNull();
		}
		// The owner has the tools by rank.
		expect((await detailFor(guild.tag, owner)).viewer.staff.manage).toBe(false);
	});

	test("reads what members read; admins, mods and players do not", async () => {
		const { guild } = await crew();
		const root = await makeUser({ role: "root" });
		const refused = [
			await makeUser({ role: "admin" }),
			await makeUser({ role: "mod" }),
			await makeUser(),
		];
		const reads = async (path: string) => {
			const read = (user: TestUser | null) =>
				call("GET", `/${guild.tag}/${path}`, user);
			expect((await read(root)).status).toBe(200);
			const answers = await Promise.all(refused.map(read));
			expect(await Promise.all(answers.map(errorCode))).toEqual(
				refused.map(() => "NOT_A_MEMBER")
			);
			expect((await read(null)).status).toBe(401);
		};
		await Promise.all(
			["contracts", "contracts/last-week", "rival-trophies"].map(reads)
		);
		const week = await call("GET", `/${guild.tag}/contracts`, root);
		expect(await week.json()).toMatchObject({ canManage: false });
	});

	test("changes are logged under root's name, never the owner's", async () => {
		const { asking, guild, invited, member, officer, owner } =
			await withPending();
		const root = await makeUser({ role: "root" });
		const { tag } = guild;
		const change = async (method: string, path: string, body?: unknown) => {
			const res = await call(method, `/${tag}${path}`, root, { body });
			expect(res.status).toBe(200);
		};
		await change("PATCH", "", { description: "Set by root" });
		await change("PUT", `/members/${member.id}/rank`, { rank: "officer" });
		await change("DELETE", `/members/${officer.id}`);
		await change("POST", `/requests/${asking.id}/accept`);
		await change("DELETE", `/invites/${invited.id}`);

		const doc = await GuildModel.findById(guild.id).lean<{
			description: string;
			ownerId: unknown;
		}>();
		expect(doc?.description).toBe("Set by root");
		expect(String(doc?.ownerId)).toBe(owner.id);
		expect(await rankOf(member)).toBe("officer");
		expect(await rankOf(officer)).toBeNull();
		expect(await rankOf(asking)).toBe("member");
		expect(await rankOf(root)).toBeNull();
		expect(await GuildPendingModel.countDocuments({ guildId: guild.id })).toBe(
			0
		);

		const lines = await staffLog(root);
		const said = [
			"changed the settings of guild",
			`made ${member.id} Officer in guild`,
			`removed ${officer.id} from guild`,
			`let ${asking.id} into guild`,
			`withdrew the invite of ${invited.id} to guild`,
		];
		expect(lines).toHaveLength(said.length);
		for (const [i, text] of said.entries()) {
			expect(lines[i]).toContain(text);
			expect(lines[i]).toContain(`[${tag}]`);
		}
		expect(await staffLog(owner)).toEqual([]);
		const events = await GuildEventModel.find({
			byId: root.id,
			guildId: guild.id,
		}).lean<{ kind: string }[]>();
		expect(events.map(({ kind }) => kind).sort()).toEqual([
			"joined",
			"kicked",
			"promoted",
		]);
	});

	test("declining a request that is not there logs nothing", async () => {
		const { asking, guild } = await withPending();
		const root = await makeUser({ role: "root" });
		const decline = (id: string) =>
			call("POST", `/${guild.tag}/requests/${id}/decline`, root);
		expect((await decline(root.id)).status).toBe(200);
		expect(await staffLog(root)).toEqual([]);
		expect((await decline(asking.id)).status).toBe(200);
		expect(await staffLog(root)).toHaveLength(1);
		expect(await rankOf(asking)).toBeNull();
	});

	test("the owner stays, and what only the owner may do stays refused", async () => {
		const { guild, member, owner } = await crew();
		const root = await makeUser({ role: "root" });
		const kick = await call(
			"DELETE",
			`/${guild.tag}/members/${owner.id}`,
			root
		);
		expect(await errorCode(kick)).toBe("GUILD_RANK_TOO_LOW");
		const demote = await call(
			"PUT",
			`/${guild.tag}/members/${owner.id}/rank`,
			root,
			{ body: { rank: "member" } }
		);
		expect(await errorCode(demote)).toBe("CANNOT_CHANGE_OWNER_RANK");
		const transfer = await call("POST", `/${guild.tag}/transfer`, root, {
			body: { userId: member.id },
		});
		expect(await errorCode(transfer)).toBe("NOT_A_MEMBER");
		const disband = await call("DELETE", `/${guild.tag}`, root);
		expect(await errorCode(disband)).toBe("NOT_A_MEMBER");
		expect(await staffLog(root)).toEqual([]);
	});

	test("root in their own guild is its owner there, without staff lines", async () => {
		const root = await makeUser({ role: "root" });
		const guild = await createGuild(root);
		const edit = await call("PATCH", `/${guild.tag}`, root, {
			body: { description: "Mine" },
		});
		expect(edit.status).toBe(200);
		expect(await staffLog(root)).toEqual([]);
	});

	test("admins, mods, players and visitors change nothing", async () => {
		const { asking, guild, invited, member } = await withPending();
		const strangers = [
			await makeUser({ role: "admin" }),
			await makeUser({ role: "mod" }),
			await makeUser(),
		];
		const tries: [string, string, unknown?][] = [
			["PATCH", "", { description: "No" }],
			["PUT", `/members/${member.id}/rank`, { rank: "officer" }],
			["DELETE", `/members/${member.id}`],
			["POST", `/requests/${asking.id}/accept`],
			["POST", `/requests/${asking.id}/decline`],
			["DELETE", `/invites/${invited.id}`],
		];
		const refuses = async ([method, path, body]: (typeof tries)[number]) => {
			const send = (user: TestUser | null) =>
				call(method, `/${guild.tag}${path}`, user, { body });
			const answers = await Promise.all(strangers.map(send));
			expect(answers.map(({ status }) => status)).toEqual(
				strangers.map(() => 403)
			);
			expect(await Promise.all(answers.map(errorCode))).toEqual(
				strangers.map(() => "NOT_A_MEMBER")
			);
			expect((await send(null)).status).toBe(401);
		};
		await Promise.all(tries.map(refuses));
		expect(await rankOf(member)).toBe("member");
		expect(await GuildPendingModel.countDocuments({ guildId: guild.id })).toBe(
			2
		);
	});
});
