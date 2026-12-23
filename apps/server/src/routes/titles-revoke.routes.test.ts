// Staff take a title away: POST /api/titles/admin/:id/revoke. The role
// matrix, validation, and what a revoke does (logged, the title rests and
// does not pass to second place).
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import { clearTestDatabase, resetTestDatabase } from "../testing/db";
import {
	awardDay,
	call,
	card,
	DailyTitleModel,
	fresh,
	gifted,
	mongoose,
	NOW,
	pageFor,
	ServerLogModel,
	signIn,
	TODAY,
	t,
	titleRefOf,
	YESTERDAY,
} from "./titles.harness";

beforeAll(async () => {
	await resetTestDatabase();
}, 120_000);

beforeEach(async () => {
	await clearTestDatabase();
	fresh();
});

afterAll(async () => {
	await clearTestDatabase();
});

describe("POST /api/titles/admin/:id/revoke", () => {
	const heldRow = async (titleId: string) => {
		const row = await DailyTitleModel.findOne({ day: TODAY, titleId }).lean();
		return String(row?._id);
	};
	const reason = { reason: "Gifted his own alts" };

	test("role matrix: only admin and root", async () => {
		const [holder, runner] = [await signIn(), await signIn()];
		await gifted(holder, 3, YESTERDAY);
		await t.xpDay(runner, YESTERDAY, 9000);
		await awardDay(TODAY, NOW);
		const gift = `/api/titles/admin/${await heldRow("gift-giver")}/revoke`;
		const xp = `/api/titles/admin/${await heldRow("fast-learner")}/revoke`;
		expect((await call("POST", gift, null, reason)).status).toBe(401);
		expect(
			(await call("POST", gift, await signIn("user"), reason)).status
		).toBe(403);
		expect((await call("POST", gift, holder, reason)).status).toBe(403);
		expect((await call("POST", gift, await signIn("mod"), reason)).status).toBe(
			403
		);
		expect(
			await DailyTitleModel.countDocuments({ revokedAt: { $exists: true } })
		).toBe(0);
		expect(
			(await call("POST", gift, await signIn("admin"), reason)).status
		).toBe(200);
		expect((await call("POST", xp, await signIn("root"), reason)).status).toBe(
			200
		);
		expect(
			await DailyTitleModel.countDocuments({ revokedAt: { $exists: true } })
		).toBe(2);
	});

	test("validation: a key, a reason, a real row that is held", async () => {
		const admin = await signIn("admin");
		const holder = await signIn();
		await gifted(holder, 3, YESTERDAY);
		await awardDay(TODAY, NOW);
		const path = `/api/titles/admin/${await heldRow("gift-giver")}/revoke`;
		expect((await call("POST", path, admin, reason, null)).status).toBe(400);
		expect((await call("POST", path, admin, { reason: "x" })).status).toBe(400);
		expect((await call("POST", path, admin, {})).status).toBe(400);
		expect(
			(await call("POST", "/api/titles/admin/not-an-id/revoke", admin, reason))
				.status
		).toBe(400);
		const missing = await call(
			"POST",
			`/api/titles/admin/${new mongoose.Types.ObjectId()}/revoke`,
			admin,
			reason
		);
		expect(missing.status).toBe(404);
		const resting = await call(
			"POST",
			`/api/titles/admin/${await heldRow("coin-shark")}/revoke`,
			admin,
			reason
		);
		expect(resting.status).toBe(409);
		expect(
			((await resting.json()) as { error: { code: string } }).error.code
		).toBe("TITLE_NOT_HELD");
		expect(
			await DailyTitleModel.countDocuments({ revokedAt: { $exists: true } })
		).toBe(0);
	});

	test("revoked: logged with the reason, the title rests and does not pass on", async () => {
		const admin = await signIn("admin");
		const [holder, second] = [await signIn(), await signIn()];
		await gifted(holder, 5, YESTERDAY);
		await gifted(second, 4, YESTERDAY);
		await awardDay(TODAY, NOW);
		expect(
			card(await pageFor(admin), "gift-giver").holder?.player?.steamId
		).toBe(holder.steamId);
		expect((await pageFor(admin)).viewer?.staff).toBe(true);
		// Held, not worn: no chip beside the name (#945).
		expect(titleRefOf(holder.id)).toBeNull();

		const path = `/api/titles/admin/${await heldRow("gift-giver")}/revoke`;
		const key = crypto.randomUUID();
		const res = await call("POST", path, admin, reason, key);
		expect(res.status).toBe(200);
		expect(await res.json()).toEqual({
			id: await heldRow("gift-giver"),
			revoked: true,
			titleId: "gift-giver",
		});

		// At once, without clearing any cache by hand.
		const page = await pageFor(admin);
		const gift = card(page, "gift-giver");
		expect(gift.state).toBe("revoked");
		expect(gift.holder).toBeNull();
		expect(JSON.stringify(page.daily.map((c) => c.holder))).not.toContain(
			second.steamId
		);
		expect(titleRefOf(holder.id)).toBeNull();
		expect(titleRefOf(second.id)).toBeNull();
		const home = (await (await call("GET", "/api/core/home")).json()) as {
			titles: unknown[];
		};
		expect(home.titles).toEqual([]);

		const row = await DailyTitleModel.findOne({
			day: TODAY,
			titleId: "gift-giver",
		}).lean();
		expect(String(row?.userId)).toBe(holder.id);
		expect(String(row?.revokedById)).toBe(admin.id);
		expect(row?.revokedReason).toBe(reason.reason);
		const logs = await ServerLogModel.find({ actorId: admin.userId }).lean();
		expect(logs).toHaveLength(1);
		expect(logs[0]?.message).toContain('took the title "Secret Saxton"');
		expect(logs[0]?.message).toContain(`<${holder.steamId}>`);
		expect(logs[0]?.message).toContain("Reason: Gifted his own alts");

		// The same request again is the same answer, not a second action.
		const replay = await call("POST", path, admin, reason, key);
		expect(replay.status).toBe(200);
		expect(replay.headers.get("idempotent-replayed")).toBe("true");
		// A new attempt says it is already gone.
		const again = await call("POST", path, admin, reason);
		expect(again.status).toBe(409);
		expect(
			((await again.json()) as { error: { code: string } }).error.code
		).toBe("TITLE_ALREADY_REVOKED");
		expect(await ServerLogModel.countDocuments({ actorId: admin.userId })).toBe(
			1
		);
		// The award job does not hand it to anybody else either.
		expect((await awardDay(TODAY, NOW)).awarded).toEqual([]);
		expect(card(await pageFor(), "gift-giver").state).toBe("revoked");
	});
});
