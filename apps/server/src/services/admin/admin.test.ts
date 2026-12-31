// bun test apps/server/src/services/admin
// Admin services: balance adjustments, the follow-up workflow and site alerts.
// Staff roles, user search and detail, the contract checks and Discord embeds
// are in admin-staff.test.ts; shared setup in admin.fixtures.ts.
import { beforeEach, describe, expect, test } from "bun:test";
import {
	LedgerEntryModel,
	mongoose,
	NotificationModel,
	ProfileModel,
	ServerLogModel,
	SiteAlertModel,
	SitePromoModel,
} from "@hype/db";
import { linkFor } from "../core/notifications";
import { makeUser, setupAdminDatabase } from "./admin.fixtures";
import {
	ALERTS_CACHE_MS,
	clearAlertsCache,
	getAlerts,
	setPromo,
	updateAlert,
} from "./alerts";
import { ADMIN_LEDGER_REASON, adjustBalance } from "./balance";
import {
	listMyActivity,
	listTeamActivity,
	logStaffAction,
	reviewFollowup,
	submitFollowup,
} from "./logs";

setupAdminDatabase();

describe("balance adjustments", () => {
	let admin: Awaited<ReturnType<typeof makeUser>>;
	beforeEach(async () => {
		admin = await makeUser("root");
	});

	test("credits through the wallet with ledger reason 'admin', notifies and logs", async () => {
		const target = await makeUser();
		const balances = await adjustBalance(admin, {
			amount: 500,
			currency: "gems",
			idempotencyKey: "key-credit-1",
			targetUserId: target.id,
		});
		expect(balances.gems).toBe(500);
		const ledger = await LedgerEntryModel.find({ userId: target.id }).lean();
		expect(ledger).toHaveLength(1);
		expect(ledger[0]?.reason).toBe(ADMIN_LEDGER_REASON);
		expect(ledger[0]?.delta).toBe(500);
		const notes = await NotificationModel.find({
			recipientId: target.id,
		}).lean();
		expect(notes.map((note) => linkFor(note))).toEqual(["/bank/history"]);
		expect(await ServerLogModel.countDocuments({ actorId: admin.id })).toBe(1);
	});

	test("debit never goes negative", async () => {
		const target = await makeUser("user", { credits: 100 });
		await expect(
			adjustBalance(admin, {
				amount: -101,
				currency: "credits",
				idempotencyKey: "key-debit-over",
				targetUserId: target.id,
			})
		).rejects.toMatchObject({ code: "INSUFFICIENT_FUNDS" });
		const p = await ProfileModel.findOne({ userId: target.id }).lean();
		expect(p?.credits).toBe(100);
	});

	test("same idempotency key applies once; the replay returns the balances", async () => {
		const target = await makeUser();
		const input = {
			amount: 10,
			currency: "tokens" as const,
			idempotencyKey: "key-dupe-123",
			targetUserId: target.id,
		};
		const first = await adjustBalance(admin, input);
		const replay = await adjustBalance(admin, input);
		expect(replay).toEqual(first);
		const p = await ProfileModel.findOne({ userId: target.id }).lean();
		expect(p?.tokens).toBe(10);
		expect(await LedgerEntryModel.countDocuments({ userId: target.id })).toBe(
			1
		);
		expect(
			await NotificationModel.countDocuments({ recipientId: target.id })
		).toBe(1);
	});

	test("missing idempotency key is refused", async () => {
		const target = await makeUser();
		await expect(
			adjustBalance(admin, {
				amount: 1,
				currency: "gems",
				idempotencyKey: "",
				targetUserId: target.id,
			})
		).rejects.toMatchObject({ code: "IDEMPOTENCY_KEY_REQUIRED" });
	});

	test("concurrent debits with balance for one → exactly one succeeds", async () => {
		const target = await makeUser("user", { gems: 100 });
		const results = await Promise.allSettled(
			Array.from({ length: 8 }, (_, i) =>
				adjustBalance(admin, {
					amount: -100,
					currency: "gems",
					idempotencyKey: `key-race-${i}`,
					targetUserId: target.id,
				})
			)
		);
		expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
		const p = await ProfileModel.findOne({ userId: target.id }).lean();
		expect(p?.gems).toBe(0);
		expect(await LedgerEntryModel.countDocuments({ userId: target.id })).toBe(
			1
		);
	});

	test("concurrent double-click with the same key → applied once", async () => {
		const target = await makeUser();
		const results = await Promise.allSettled(
			Array.from({ length: 5 }, () =>
				adjustBalance(admin, {
					amount: 25,
					currency: "luckycoins",
					idempotencyKey: "key-double-click",
					targetUserId: target.id,
				})
			)
		);
		// Every caller gets the balances; the adjustment is applied once.
		expect(results.every((r) => r.status === "fulfilled")).toBe(true);
		const p = await ProfileModel.findOne({ userId: target.id }).lean();
		expect(p?.luckycoins).toBe(25);
		expect(await LedgerEntryModel.countDocuments({ userId: target.id })).toBe(
			1
		);
	});

	test("rejects zero / non-integer amounts and unknown players", async () => {
		await expect(
			adjustBalance(admin, {
				amount: 0,
				currency: "gems",
				idempotencyKey: "key-zero-00",
				targetUserId: admin.id,
			})
		).rejects.toMatchObject({ code: "INVALID_AMOUNT" });
		await expect(
			adjustBalance(admin, {
				amount: 5,
				currency: "gems",
				idempotencyKey: "key-ghost-0",
				targetUserId: new mongoose.Types.ObjectId(),
			})
		).rejects.toMatchObject({ code: "NOT_FOUND" });
	});
});

describe("follow-up workflow", () => {
	test("request → submit → reject → resubmit, with notifications", async () => {
		const root = await makeUser("root");
		const mod = await makeUser("mod");
		const log = await logStaffAction(mod, 'ran remote command "sm_kick x"', {
			hostname: "RCON",
		});
		expect(log?.status).toBe("optional");
		const id = String(log?._id);

		const requested = await reviewFollowup(id, "request", root.id);
		expect(requested.status).toBe("required");
		// Requesting twice is a conflict and does not notify again.
		await expect(reviewFollowup(id, "request", root.id)).rejects.toMatchObject({
			code: "INVALID_STATUS",
		});
		// Rejecting something not submitted is refused.
		await expect(reviewFollowup(id, "reject", root.id)).rejects.toMatchObject({
			code: "INVALID_STATUS",
		});
		expect(
			await NotificationModel.countDocuments({ recipientId: mod.id })
		).toBe(1);

		const mine = await listMyActivity(mod.id);
		expect(mine.actionRequired.map((r) => String(r._id))).toContain(id);

		// Only the owner may explain.
		await expect(submitFollowup(id, root.id, "not mine")).rejects.toMatchObject(
			{ code: "NOT_FOUND" }
		);
		await expect(submitFollowup(id, mod.id, "   ")).rejects.toMatchObject({
			code: "EMPTY_EXPLANATION",
		});
		const submitted = await submitFollowup(id, mod.id, "He was spamming.");
		expect(submitted.status).toBe("submitted");

		const team = await listTeamActivity();
		expect(team.queue.map((r) => String(r._id))).toContain(id);

		const rejected = await reviewFollowup(id, "reject", root.id);
		expect(rejected.status).toBe("rejected");
		expect(
			await NotificationModel.countDocuments({ recipientId: mod.id })
		).toBe(2);
		const resubmitted = await submitFollowup(id, mod.id, "More detail.");
		expect(resubmitted.explanation).toBe("More detail.");
	});

	test("the notices about an old action do not call it a recent one", async () => {
		const root = await makeUser("root");
		const mod = await makeUser("mod");
		const [log] = await ServerLogModel.create([
			{
				actorId: mod.id,
				createdAt: new Date(Date.now() - 30 * 86_400_000),
				message: "banned a player",
				status: "optional",
			},
		]);
		const id = String(log?._id);
		await reviewFollowup(id, "request", root.id);
		await submitFollowup(id, mod.id, "Spam.");
		await reviewFollowup(id, "reject", root.id);

		const notices = await NotificationModel.find({
			recipientId: mod.id,
		}).lean();
		expect(notices).toHaveLength(2);
		for (const { message } of notices) {
			expect(message).toContain("an action you performed.");
			expect(message).not.toContain("7 days");
		}
	});

	test("accept: submitted only, once, with one notice; then it is history", async () => {
		const root = await makeUser("root");
		const mod = await makeUser("mod");
		const log = await logStaffAction(mod, "kicked a player");
		const id = String(log?._id);
		const notices = () =>
			NotificationModel.find({
				recipientId: mod.id,
				type: "admin.followup.accept",
			}).lean();
		const refused = () =>
			expect(reviewFollowup(id, "accept", root.id)).rejects.toMatchObject({
				code: "INVALID_STATUS",
				status: 409,
			});

		// Nothing to accept while it is optional, required or rejected.
		await refused();
		await reviewFollowup(id, "request", root.id);
		await refused();
		await submitFollowup(id, mod.id, "Spam.");
		await reviewFollowup(id, "reject", root.id);
		await refused();
		expect(await notices()).toHaveLength(0);

		// Two accepts at once: one counts, the other is a conflict.
		await submitFollowup(id, mod.id, "He was spamming.");
		const both = await Promise.allSettled([
			reviewFollowup(id, "accept", root.id),
			reviewFollowup(id, "accept", root.id),
		]);
		expect(both.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
		await refused();
		const sent = await notices();
		expect(sent).toHaveLength(1);
		expect(sent[0]?.title).toContain("Accepted");

		const stored = await ServerLogModel.findById(id).lean();
		expect(stored?.status).toBe("accepted");
		expect(stored?.explanation).toBe("He was spamming.");
		expect(String(stored?.reviewedBy)).toBe(String(root.id));

		const team = await listTeamActivity();
		expect(team.queue.map((r) => r.id)).not.toContain(id);
		expect(team.past.find((r) => r.id === id)?.status).toBe("accepted");
		const mine = await listMyActivity(mod.id);
		expect(mine.actionRequired.map((r) => r.id)).not.toContain(id);
		expect(mine.past.find((r) => r.id === id)?.status).toBe("accepted");
	});

	test("an accepted follow up is closed until root asks again", async () => {
		const root = await makeUser("root");
		const mod = await makeUser("mod");
		const log = await logStaffAction(mod, "muted a player");
		const id = String(log?._id);
		await submitFollowup(id, mod.id, "Mic spam.");
		await reviewFollowup(id, "accept", root.id);

		await expect(submitFollowup(id, mod.id, "Edited")).rejects.toMatchObject({
			code: "INVALID_STATUS",
			status: 409,
		});
		// Someone else still learns nothing about it.
		await expect(submitFollowup(id, root.id, "x")).rejects.toMatchObject({
			code: "NOT_FOUND",
		});
		await expect(reviewFollowup(id, "reject", root.id)).rejects.toMatchObject({
			code: "INVALID_STATUS",
		});

		await reviewFollowup(id, "request", root.id);
		const again = await submitFollowup(id, mod.id, "Mic spam, twice.");
		expect(again.status).toBe("submitted");
	});

	test("team queue excludes map-rating logs; old logs fall out of the window", async () => {
		const mod = await makeUser("mod");
		await ServerLogModel.create([
			{
				actorId: mod.id,
				message: "x<[U:1:1]><> rated map 5",
				status: "required",
			},
			{
				actorId: mod.id,
				createdAt: new Date(Date.now() - 8 * 86_400_000),
				message: "old",
				status: "optional",
			},
			{
				actorId: mod.id,
				createdAt: new Date(Date.now() - 30 * 86_400_000),
				message: "old but required",
				status: "required",
			},
		]);
		const team = await listTeamActivity();
		expect(team.queue.some((r) => r.message.includes("rated"))).toBe(false);
		expect(team.past.some((r) => r.message === "old")).toBe(false);
		const mine = await listMyActivity(mod.id);
		expect(
			mine.actionRequired.some((r) => r.message === "old but required")
		).toBe(true);
		expect(mine.past.some((r) => r.message === "old")).toBe(false);
	});

	test("the entry a link names is listed however old, to its owner and root (#3323)", async () => {
		const mod = await makeUser("mod");
		const other = await makeUser("mod");
		const log = await ServerLogModel.create({
			actorId: mod.id,
			createdAt: new Date(Date.now() - 30 * 86_400_000),
			message: "an old kick",
			status: "accepted",
		});
		const id = String(log._id);
		const ids = (rows: { id: string }[]) => rows.map((r) => r.id);

		expect(ids((await listMyActivity(mod.id)).past)).toEqual([]);
		const mine = await listMyActivity(mod.id, id);
		expect(ids(mine.past)).toEqual([id]);
		expect(ids((await listTeamActivity()).past)).not.toContain(id);
		expect(ids((await listTeamActivity(id)).past)).toContain(id);
		// Another staff member learns nothing about it.
		const theirs = await listMyActivity(other.id, id);
		expect(theirs).toEqual({ actionRequired: [], past: [] });

		// One that the list has already is not there twice.
		const fresh = await logStaffAction(mod, "kicked a player");
		const freshId = String(fresh?._id);
		expect(ids((await listMyActivity(mod.id, freshId)).past)).toEqual([
			freshId,
		]);
	});
});

describe("alerts", () => {
	test("save bumps version, sanitizes markdown, enforces rules", async () => {
		const admin = await makeUser("admin");
		const before = await getAlerts();
		expect(before.global.active).toBe(false);
		const saved = await updateAlert(
			"global",
			{
				background: "",
				color: "gradient",
				icon: "bullhorn",
				message: "Hello\\n\\n<script>alert(1)</script>\\n\\n**world**",
				title: "News",
				videoLink: "",
				videoType: "none",
			},
			admin.id
		);
		expect(saved.active).toBe(true);
		expect(saved.message).toContain("\n");
		expect(saved.messageHtml).not.toContain("<script");
		expect(saved.messageHtml).toContain("<strong>world</strong>");
		await expect(
			updateAlert("home", { ...saved, color: "gradient" }, admin.id)
		).rejects.toMatchObject({ code: "INVALID_COLOR" });
		await expect(
			updateAlert(
				"home",
				{ ...saved, color: "info", videoLink: "bad id!", videoType: "youtube" },
				admin.id
			)
		).rejects.toMatchObject({ code: "INVALID_VIDEO" });
		const again = await updateAlert("global", saved, admin.id);
		expect(again.version > saved.version).toBe(true);
	});

	test("public read is cached in-process and cleared on save", async () => {
		const admin = await makeUser("admin");
		const first = await getAlerts();
		// A write that bypasses updateAlert is not seen until the TTL passes…
		await SiteAlertModel.updateOne(
			{ key: "global" },
			{ $set: { title: "Changed behind the cache" } }
		);
		expect(getAlerts()).toBe(getAlerts());
		expect((await getAlerts()).global.title).toBe(first.global.title);
		expect(
			(await getAlerts(Date.now() + ALERTS_CACHE_MS + 1)).global.title
		).toBe("Changed behind the cache");
		// …while updateAlert invalidates immediately.
		const saved = await updateAlert(
			"global",
			{ ...first.global, title: "Fresh" },
			admin.id
		);
		expect(saved.title).toBe("Fresh");
		expect((await getAlerts()).global.title).toBe("Fresh");
	});

	test("the Renown promo is off until an admin turns it on", async () => {
		const admin = await makeUser("admin");
		await SitePromoModel.deleteMany({});
		clearAlertsCache();
		expect((await getAlerts()).promos.renown).toEqual({
			enabled: false,
			key: "renown",
			updatedAt: null,
		});
		const on = await setPromo("renown", true, admin.id);
		expect(on.previous).toBe(false);
		expect(on.promo.enabled).toBe(true);
		expect(on.promo.updatedAt).not.toBeNull();
		// The switch clears the cached public read at once.
		expect((await getAlerts()).promos.renown.enabled).toBe(true);
		const again = await setPromo("renown", true, admin.id);
		expect(again.previous).toBe(true);
		const off = await setPromo("renown", false, admin.id);
		expect(off.previous).toBe(true);
		expect((await getAlerts()).promos.renown.enabled).toBe(false);
		expect(await SitePromoModel.countDocuments()).toBe(1);
	});
});
