// Regressions for the parity2 / admin review (r5), bans: the website unban
// lifts in-game bans, website bans are Ban rows (history), and the banned
// page's token shows the player's own reason with a sign-in-free appeal.
import { describe, expect, test } from "bun:test";
import {
	BanModel,
	GamePlayerRevModel,
	ServerLogModel,
	SupportTicketModel,
	UserModel,
} from "@hype/db";

import { loadParityAdminSuite } from "./parity-admin.fixtures";

const { app, call, ENV, makeUser, origin, staff } =
	await loadParityAdminSuite();
const { getActiveBan } = await import("../../services/core/bans");
const { signBanToken } = await import("@hype/auth/lib/ban-token");

// The mod asked first, so root lifting it ends that vote as a root decision.
const ROOT_LIFT_RE = /decided by root: ban of .* lifted/;

describe("website unban (parity2-web-unban-leaves-ingame-ban)", () => {
	test("lifts an in-game ban issued by another staff member and re-syncs servers", async () => {
		const player = await makeUser("user");
		const other = await makeUser("mod");
		const now = new Date();
		await BanModel.create({
			bannedById: other.id,
			createdAt: now,
			expiresAt: new Date(now.getTime() + 86_400_000),
			lengthSeconds: 86_400,
			reason: "in-game ban",
			steamId: player.steamId,
			userId: player.id,
		});
		await UserModel.updateOne(
			{ _id: player.id },
			{
				$set: {
					banExpires: new Date(now.getTime() + 86_400_000),
					banned: true,
					banReason: "in-game ban",
				},
			}
		);
		expect(await getActiveBan(player.steamId)).not.toBeNull();

		const noReason = await call("POST", `/api/admin/users/${player.id}/unban`, {
			body: {},
			user: staff.mod,
		});
		expect(noReason.status).toBe(400);

		// A mod can not lift another staff member's ban alone: it goes to a
		// staff vote (ban-reviews.routes.test.ts). Root lifts it now.
		const asked = await call("POST", `/api/admin/users/${player.id}/unban`, {
			body: { reason: "wrongful ban" },
			user: staff.mod,
		});
		expect(asked.status).toBe(200);
		expect(((await asked.json()) as { pending: boolean }).pending).toBe(true);
		expect(await getActiveBan(player.steamId)).not.toBeNull();

		const res = await call("POST", `/api/admin/users/${player.id}/unban`, {
			body: { reason: "wrongful ban" },
			user: staff.root,
		});
		expect(res.status).toBe(200);
		expect(((await res.json()) as { revoked: number }).revoked).toBe(1);
		expect(await getActiveBan(player.steamId)).toBeNull();
		const row = await BanModel.findOne({ steamId: player.steamId }).lean();
		expect(row?.revokedAt).toBeInstanceOf(Date);
		expect(String(row?.revokedById)).toBe(staff.root.id);
		expect((await UserModel.findById(player.id).lean())?.banned).toBe(false);
		const revs = await GamePlayerRevModel.findOne({
			steamId: player.steamId,
		}).lean<{ revs?: Record<string, string> }>();
		expect(revs?.revs?.bans).toBeString();
		const log = await ServerLogModel.findOne({
			actorId: staff.root.id,
			message: ROOT_LIFT_RE,
		}).lean();
		expect(log?.message).toContain("wrongful ban");
	});

	test("a website ban is a Ban row (history) and the ban id is shown", async () => {
		const player = await makeUser("user");
		const res = await call("POST", `/api/admin/users/${player.id}/ban`, {
			body: { expiresInDays: 3, reason: "spam" },
			user: staff.mod,
		});
		expect(res.status).toBe(200);
		const { banId } = (await res.json()) as { banId: string };
		const active = await getActiveBan(player.steamId);
		expect(active?.id).toBe(banId);
		expect(active?.reason).toBe("spam");
		const detail = (await (
			await call("GET", `/api/admin/users/${player.id}`, { user: staff.mod })
		).json()) as { bans: { id: string; reason: string }[] };
		expect(detail.bans.map((b) => b.id)).toContain(banId);
	});
});

describe("banned page token + appeal (parity2-banned-page-hides-reason)", () => {
	test("the token shows the player's own reason; the appeal is one ticket", async () => {
		const player = await makeUser("user");
		await call("POST", `/api/admin/users/${player.id}/ban`, {
			body: { reason: "cheating" },
			user: staff.mod,
		});
		const anon = (await (
			await app.request(`/api/core/bans/status?steamId=${player.steamId}`)
		).json()) as { ban: { reason: string | null } };
		expect(anon.ban.reason).toBeNull();

		const token = signBanToken(ENV.BETTER_AUTH_SECRET, player.steamId);
		const own = (await (
			await app.request(
				`/api/core/bans/status?token=${encodeURIComponent(token)}`
			)
		).json()) as { ban: { permanent: boolean; reason: string } };
		expect(own.ban.reason).toBe("cheating");
		expect(own.ban.permanent).toBe(true);

		const appeal = (body: unknown) =>
			app.request("/api/core/bans/appeal", {
				body: JSON.stringify(body),
				headers: { "content-type": "application/json", origin },
				method: "POST",
			});
		const forged = await appeal({
			message: "This ban is a mistake, please check the demo.",
			token: `${token.slice(0, -1)}${token.endsWith("A") ? "B" : "A"}`,
		});
		expect(forged.status).toBe(401);
		const first = await appeal({
			message: "This ban is a mistake, please check the demo.",
			token,
		});
		expect(first.status).toBe(201);
		const { number } = (await first.json()) as { number: number };
		const again = await appeal({
			message: "Sending it twice by accident, same appeal.",
			token,
		});
		expect(again.status).toBe(200);
		expect(((await again.json()) as { number: number }).number).toBe(number);
		const ticket = await SupportTicketModel.findOne({ number }).lean();
		expect(ticket?.category).toBe("Appeal a Ban");
		expect(String(ticket?.userId)).toBe(player.id);
		const status = (await (
			await app.request(
				`/api/core/bans/status?token=${encodeURIComponent(token)}`
			)
		).json()) as { appeal: { number: number } | null };
		expect(status.appeal?.number).toBe(number);
	});
});
