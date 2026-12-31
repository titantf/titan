// Strikes over the API (#221): who may strike whom, the count, the ban of the
// third strike on the normal ban path, staff rights going with it, taking a
// strike back, staff whose role covers only some servers, and who sees what.
import { beforeAll, describe, expect, spyOn, test } from "bun:test";
import {
	BanAppealMessageModel,
	BanAppealModel,
	BanModel,
	BanReviewModel,
	NotificationModel,
	RoleGrantModel,
	ServerLogModel,
	StrikeModel,
	StrikeSettingsModel,
	UserModel,
} from "@hype/db";

import type { SessionUser } from "../../testing/session-users";
import { loadParityAdminSuite } from "./parity-admin.fixtures";

const TOOK_BACK = /took back a strike/;

const { call, makeUser, staff } = await loadParityAdminSuite();
const { getActiveBan } = await import("../../services/core/bans");
const { isBanOpenPath } = await import("../../lib/ban-gate");
const { sweepStrikeBans } = await import("../../services/admin/strike-ban");
const { recordStrike } = await import("../../services/admin/strikes");
const { withTransaction } = await import("@hype/db/lib/tx");
const { createBanAppeal } = await import("../../services/support/ban-appeals");

const REASON = "Spawn camping after a warning";

interface Given {
	active: number;
	banned: boolean;
	id: string;
	limit: number;
	waiting: boolean;
}
interface Listed {
	active: number;
	canGive: boolean;
	hidden: boolean;
	items: {
		autoBanned: boolean;
		canConfirm: boolean;
		canRemove: boolean;
		confirm: string | null;
		givenBy: { id: string } | null;
		id: string;
	}[];
	limit: number;
}

beforeAll(async () => {
	await Promise.all([
		StrikeModel.init(),
		StrikeSettingsModel.init(),
		BanReviewModel.init(),
	]);
}, 60_000);

const json = async <T>(res: Response) => (await res.json()) as T;
const codeOf = async (res: Response) =>
	(await json<{ error: { code: string } }>(res)).error.code;

const give = (by: SessionUser, target: SessionUser, extra = {}) =>
	call("POST", `/api/admin/users/${target.id}/strikes`, {
		body: { reason: REASON, ...extra },
		user: by,
	});

async function given(by: SessionUser, target: SessionUser, extra = {}) {
	const res = await give(by, target, extra);
	expect(res.status).toBe(200);
	return await json<Given>(res);
}

const list = async (by: SessionUser, target: SessionUser) =>
	await json<Listed>(
		await call("GET", `/api/admin/users/${target.id}/strikes`, { user: by })
	);

const remove = (by: SessionUser, strikeId: string) =>
	call("POST", `/api/admin/strikes/${strikeId}/remove`, {
		body: { reason: "The appeal was right" },
		user: by,
	});

const roleOf = async (user: SessionUser) =>
	(await UserModel.findById(user.id).lean())?.role;

/** Two servers never share an address, so each made up one gets its own port. */
let nextPort = 27_015;

/** A staff member whose grant covers one (made up) server only. */
async function limitedMod() {
	const { GameServerModel } = await import("@hype/db");
	const mod = await makeUser("mod");
	nextPort += 1;
	const server = await GameServerModel.create({
		address: `127.0.0.1:${nextPort}`,
		enabled: true,
	});
	await RoleGrantModel.create({
		flags: "o",
		servers: [String(server._id)],
		steamId: mod.steamId,
	});
	return { mod, serverId: String(server._id) };
}

describe("who may strike whom", () => {
	test("not yourself, not your rank or above, never the owner, always a reason", async () => {
		const player = await makeUser("user");
		const mod2 = await makeUser("mod");
		const self = await give(staff.admin, staff.admin);
		expect(self.status).toBe(400);
		expect(await codeOf(self)).toBe("CANNOT_MODIFY_SELF");
		expect((await give(staff.mod, mod2)).status).toBe(403);
		expect((await give(staff.mod, staff.admin)).status).toBe(403);
		const owner = await give(staff.admin, staff.root);
		expect(owner.status).toBe(403);
		expect(await codeOf(owner)).toBe("TARGET_IMMUNE");
		const blank = await call("POST", `/api/admin/users/${player.id}/strikes`, {
			body: { reason: " " },
			user: staff.mod,
		});
		expect(blank.status).toBe(400);
		expect((await give(player, mod2)).status).toBe(403);
		expect(await StrikeModel.countDocuments({ userId: player.id })).toBe(0);
	});
});

describe("three strikes", () => {
	test("two warn, the third bans for good; taking one back lifts that ban", async () => {
		const player = await makeUser("user", "Three Strikes");
		expect(await given(staff.mod, player)).toMatchObject({
			active: 1,
			banned: false,
			limit: 3,
		});
		expect(await given(staff.admin, player)).toMatchObject({ active: 2 });
		expect(await getActiveBan(player.steamId)).toBeNull();
		const mine = await json<{
			active: number;
			items: Record<string, unknown>[];
		}>(await call("GET", "/api/me/strikes", { user: player }));
		expect(mine.active).toBe(2);
		expect(mine.items[0]).toMatchObject({ reason: REASON });
		expect(mine.items[0]).not.toHaveProperty("givenBy");
		expect(mine.items[0]).not.toHaveProperty("evidence");

		const third = await given(staff.mod, player);
		expect(third).toMatchObject({ active: 3, banned: true, waiting: false });
		const ban = await getActiveBan(player.steamId);
		expect(ban).toMatchObject({ permanent: true });
		expect(ban?.reason).toBe(`Strike 3 of 3: ${REASON}`);
		// The normal ban path: a staff vote opens, in the giver's name.
		const review = await BanReviewModel.findOne({
			status: "open",
			userId: player.id,
		}).lean();
		expect(String(review?.bannedById)).toBe(staff.mod.id);
		expect(
			await NotificationModel.countDocuments({
				recipientId: player.id,
				type: "strike.given",
			})
		).toBe(3);

		// A fourth strike does not ban again (that would end the vote).
		await given(staff.mod, player);
		expect(await BanModel.countDocuments({ steamId: player.steamId })).toBe(1);

		const strikes = await list(staff.admin, player);
		expect(strikes.active).toBe(4);
		const [newest, caused] = strikes.items;
		expect(caused?.autoBanned).toBe(true);
		const first = await json<{ active: number; unbanned: boolean }>(
			await remove(staff.admin, newest?.id ?? "")
		);
		expect(first).toMatchObject({ active: 3, unbanned: false });
		expect(await getActiveBan(player.steamId)).not.toBeNull();
		// Any strike below the limit lifts it, not only the one that caused it.
		const oldest = strikes.items.at(-1)?.id ?? "";
		expect(await json(await remove(staff.admin, oldest))).toMatchObject({
			active: 2,
			unbanned: true,
		});
		expect(await getActiveBan(player.steamId)).toBeNull();
		expect((await UserModel.findById(player.id).lean())?.banned).toBe(false);
		const closed = await BanReviewModel.findById(review?._id).lean();
		expect(closed?.outcome).toBe("void");
		const again = await remove(staff.admin, oldest);
		expect(again.status).toBe(409);
		expect(await codeOf(again)).toBe("STRIKE_REMOVED");
	});

	test("a warning can carry a timed ban, which stays when the strike goes", async () => {
		const player = await makeUser("user");
		const { id } = await given(staff.mod, player, { banMinutes: 60 });
		const ban = await getActiveBan(player.steamId);
		expect(ban).toMatchObject({ permanent: false, reason: REASON });
		expect((await remove(staff.mod, id)).status).toBe(200);
		expect(await getActiveBan(player.steamId)).not.toBeNull();
	});

	test("the third strike takes a staff member's rights with it", async () => {
		const mod = await makeUser("mod");
		for (let i = 0; i < 2; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: strikes are given one after the other
			await given(staff.admin, mod);
		}
		expect(await roleOf(mod)).toBe("mod");
		expect(await given(staff.root, mod)).toMatchObject({ banned: true });
		expect(await roleOf(mod)).toBe("user");
		expect(await getActiveBan(mod.steamId)).toMatchObject({ permanent: true });
	});

	test("the job writes a ban its request never got to", async () => {
		const player = await makeUser("user");
		const past = new Date(Date.now() - 10 * 60_000);
		for (let i = 0; i < 3; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: strikes are given one after the other
			await withTransaction((session) =>
				recordStrike(
					{
						giver: { id: staff.mod.id, name: "Mod" },
						incidentKey: null,
						reason: REASON,
						scope: ["*"],
						source: "website",
						target: {
							id: player.id,
							name: "Late",
							role: "user",
							steamId: player.steamId,
						},
					},
					past,
					session
				)
			);
		}
		expect(await getActiveBan(player.steamId)).toBeNull();
		// The ban cannot be written: counted, so staff are told, and tried again.
		const broken = spyOn(StrikeModel, "updateOne").mockImplementation(() => {
			throw new Error("the database is away");
		});
		expect(await sweepStrikeBans()).toEqual({ failed: 1, written: 0 });
		broken.mockRestore();
		expect(await getActiveBan(player.steamId)).toBeNull();
		expect(await sweepStrikeBans()).toEqual({ failed: 0, written: 1 });
		expect(await getActiveBan(player.steamId)).not.toBeNull();
		expect(await sweepStrikeBans()).toEqual({ failed: 0, written: 0 });
	});
});

describe("staff limited to some servers", () => {
	test("their third strike waits for staff with rights everywhere", async () => {
		const { mod, serverId } = await limitedMod();
		const player = await makeUser("user");
		await given(staff.admin, player);
		await given(staff.admin, player);
		const third = await given(mod, player);
		expect(third).toMatchObject({ banned: false, waiting: true });
		expect(await getActiveBan(player.steamId)).toBeNull();
		const local = await BanModel.findOne({ steamId: player.steamId }).lean();
		expect(local).toMatchObject({ permanent: false, servers: [serverId] });
		expect(
			await NotificationModel.countDocuments({
				recipientId: staff.admin.id,
				type: "strike.confirm",
			})
		).toBe(1);

		const confirm = (by: SessionUser, ban: boolean) =>
			call("POST", `/api/admin/strikes/${third.id}/confirm`, {
				body: { ban, reason: "I read all three" },
				user: by,
			});
		const own = await confirm(mod, true);
		expect(own.status).toBe(403);
		expect(await codeOf(own)).toBe("OUTSIDE_STAFF_SCOPE");
		const seen = await list(staff.admin, player);
		expect(seen.items[0]).toMatchObject({
			canConfirm: true,
			confirm: "waiting",
		});
		expect((await confirm(staff.admin, true)).status).toBe(200);
		expect(await getActiveBan(player.steamId)).toMatchObject({
			permanent: true,
		});
		const late = await confirm(staff.admin, false);
		expect(late.status).toBe(409);
		expect(await codeOf(late)).toBe("STRIKE_NOT_WAITING");
	});

	test("taking the fourth back leaves the ban waiting on the third", async () => {
		const { mod } = await limitedMod();
		const player = await makeUser("user");
		await given(staff.admin, player);
		await given(staff.admin, player);
		const third = await given(mod, player);
		const fourth = await given(mod, player);
		expect(fourth).toMatchObject({ active: 4, waiting: true });
		expect((await remove(staff.admin, fourth.id)).status).toBe(200);
		const seen = await list(staff.admin, player);
		expect(seen.active).toBe(3);
		expect(seen.items.find((s) => s.id === third.id)).toMatchObject({
			canConfirm: true,
			confirm: "waiting",
		});
	});

	test("a declined ban leaves the strikes and no website ban", async () => {
		const { mod } = await limitedMod();
		const player = await makeUser("user");
		await given(staff.admin, player);
		await given(staff.admin, player);
		const third = await given(mod, player);
		const res = await call("POST", `/api/admin/strikes/${third.id}/confirm`, {
			body: { ban: false, reason: "A timed ban is enough" },
			user: staff.admin,
		});
		expect(await json(res)).toMatchObject({ banned: false, ok: true });
		expect(await getActiveBan(player.steamId)).toBeNull();
		expect((await list(staff.admin, player)).active).toBe(3);
		// They read "Staff now decide about a permanent ban": now they read how.
		expect(
			await NotificationModel.countDocuments({
				recipientId: player.id,
				type: "strike.declined",
			})
		).toBe(1);
	});
});

describe("taking a strike back", () => {
	test("the giver or an admin, never your own", async () => {
		const player = await makeUser("user");
		const mod2 = await makeUser("mod");
		const byMod = await given(staff.mod, player);
		expect((await remove(mod2, byMod.id)).status).toBe(403);
		expect((await remove(staff.mod, byMod.id)).status).toBe(200);
		const onStaff = await given(staff.root, staff.admin);
		expect((await remove(staff.admin, onStaff.id)).status).toBe(403);
		expect((await remove(staff.root, onStaff.id)).status).toBe(200);
		expect(
			await ServerLogModel.countDocuments({
				actorId: staff.root.id,
				message: TOOK_BACK,
			})
		).toBe(1);
	});

	test("answers the open appeal, unless another ban is left", async () => {
		const appealAfter = async (otherBan: boolean) => {
			const player = await makeUser("user");
			await given(staff.mod, player);
			await given(staff.mod, player);
			const third = await given(staff.mod, player);
			expect(third.banned).toBe(true);
			const { number } = await createBanAppeal(
				{
					name: player.name,
					role: "user",
					steamId: player.steamId,
					userId: player.id,
				},
				"The third strike was not me, please check the demo."
			);
			if (otherBan) {
				await BanModel.create({
					bannedById: staff.admin.id,
					permanent: true,
					reason: "Aimbot",
					steamId: player.steamId,
					userId: player.id,
				});
			}
			expect((await remove(staff.admin, third.id)).status).toBe(200);
			const appeal = await BanAppealModel.findOne({ number }).lean();
			const answers = await BanAppealMessageModel.find({
				appealId: appeal?._id,
			}).lean();
			return { answers: answers.map((a) => a.message), status: appeal?.status };
		};
		expect(await appealAfter(false)).toEqual({
			answers: ["Staff took back a strike, and that lifted your ban."],
			status: "accepted",
		});
		expect(await appealAfter(true)).toEqual({ answers: [], status: "new" });
	});
});

describe("who sees strikes", () => {
	test("a staff member's strikes show to higher ranks only", async () => {
		const mod = await makeUser("mod");
		const other = await makeUser("mod");
		await given(staff.admin, mod);
		expect(await list(staff.admin, mod)).toMatchObject({
			active: 1,
			canGive: true,
			hidden: false,
		});
		expect(await list(other, mod)).toMatchObject({
			active: 0,
			canGive: false,
			hidden: true,
			items: [],
		});
		// Also after they left staff.
		await UserModel.updateOne({ _id: mod.id }, { $set: { role: "user" } });
		expect(await list(other, mod)).toMatchObject({ active: 0, hidden: true });
	});

	test("a banned player still reads their own strikes", () => {
		expect(isBanOpenPath("GET", "/api/me/strikes")).toBe(true);
	});
});

describe("settings", () => {
	test("only root changes them; without the automatic ban nobody is banned", async () => {
		const body = { autoBan: false, limit: 2, reason: "trying a lower limit" };
		const put = (user: SessionUser) =>
			call("PUT", "/api/admin/strikes/settings", { body, user });
		expect((await put(staff.admin)).status).toBe(403);
		expect((await put(staff.root)).status).toBe(200);
		const player = await makeUser("user");
		await given(staff.mod, player);
		expect(await given(staff.mod, player)).toMatchObject({
			active: 2,
			banned: false,
			limit: 2,
		});
		expect(await getActiveBan(player.steamId)).toBeNull();
	});
});
