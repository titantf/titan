// An unban without a vote lifts only the bans it was decided on: one that other
// staff give at that moment stays (titantf/titan#6537).
import { beforeAll, expect, spyOn, test } from "bun:test";
import { BanModel, BanReviewModel, ServerLogModel } from "@hype/db";

import type { SessionUser } from "../../testing/session-users";
import { loadParityAdminSuite } from "./parity-admin.fixtures";

const { call, makeUser, staff } = await loadParityAdminSuite();
const { getActiveBan } = await import("../../services/core/bans");

const NEWER_STAYS = /a newer one stays/;

beforeAll(async () => {
	await BanReviewModel.init();
}, 60_000);

async function ban(by: SessionUser, player: SessionUser): Promise<void> {
	const res = await call("POST", `/api/admin/users/${player.id}/ban`, {
		body: { expiresInDays: 2, reason: "aimbot in a ranked match" },
		user: by,
	});
	expect(res.status).toBe(200);
}

const unban = (by: SessionUser, player: SessionUser) =>
	call("POST", `/api/admin/users/${player.id}/unban`, {
		body: { reason: "my mistake, wrong player" },
		user: by,
	});

test("a ban given between the decision and the lift stays", async () => {
	const player = await makeUser("user");
	await ban(staff.mod, player);

	// The decision has read the bans and looks for an open vote next: another
	// staff member bans the player right then.
	const armed = spyOn(BanReviewModel, "findOne").mockImplementationOnce(
		(() => ({
			session: () => ({
				lean: async () => {
					await ban(staff.admin, player);
					return null;
				},
			}),
		})) as never
	);
	let res: Response;
	try {
		res = await unban(staff.mod, player);
	} finally {
		armed.mockRestore();
	}
	expect(res.status).toBe(200);
	expect(await res.json()).toMatchObject({ pending: false, revoked: 1 });

	expect(await getActiveBan(player.steamId)).not.toBeNull();
	const active = await BanModel.find({
		revokedAt: { $exists: false },
		steamId: player.steamId,
	}).lean();
	expect(active.map((row) => String(row.bannedById))).toEqual([staff.admin.id]);
	expect(await ServerLogModel.countDocuments({ message: NEWER_STAYS })).toBe(1);

	// The one that is left is another staff member's: it needs a vote.
	expect(await (await unban(staff.mod, player)).json()).toMatchObject({
		pending: true,
	});
});

test("with no other ban the player is free", async () => {
	const player = await makeUser("user");
	await ban(staff.mod, player);
	expect(await (await unban(staff.mod, player)).json()).toMatchObject({
		pending: false,
		revoked: 1,
	});
	expect(await getActiveBan(player.steamId)).toBeNull();
});
