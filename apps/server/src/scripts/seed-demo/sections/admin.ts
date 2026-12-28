// Staff console data and remaining economy flows: a ban, site alerts,
// coupons + redemption, referrals, gem exchange orders, Titan+ key order
// (when the trade bot is enabled), and read/unread notifications.
import { ReferralModel } from "@hype/db";

import type { Seeder } from "../context";

export async function seedAdmin(s: Seeder): Promise<void> {
	const root = s.user("root");
	const admin = s.user("u01");

	// Ban the griefer (7 days) — the e2e flow bans someone else.
	await s.attempt(admin, "POST", `/admin/users/${s.user("u33").id}/ban`, {
		expiresInDays: 7,
		reason: "Griefing on MvM #1 (report #1)",
	});

	// Site alerts.
	await s.attempt(admin, "PUT", "/admin/alerts/global", {
		color: "info",
		icon: "megaphone",
		message: "Double XP weekend is live on every MvM server!",
		title: "Double XP",
		videoType: "none",
	});
	await s.attempt(admin, "PUT", "/admin/alerts/home", {
		color: "primary",
		icon: "sparkles",
		message: "Patch 4.2 is out — read the notes on the blog.",
		title: "Harvest Moon",
		videoType: "none",
	});

	// Coupons: one redeemed, one unused.
	await s.attempt(root, "POST", "/commerce/admin/coupons", {
		code: "WELCOME2026",
		comments: "New player promo",
		reward: { amount: 500, type: "credits" },
		rewardText: "$5 credits",
		uses: 100,
		validSeconds: 60 * 86_400,
	});
	await s.attempt(root, "POST", "/commerce/admin/coupons", {
		code: "GEMRAIN",
		reward: { amount: 250, type: "gems" },
		rewardText: "250 gems",
		uses: 10,
		validSeconds: 7 * 86_400,
	});
	for (const key of ["u06", "u07", "u35"]) {
		await s.attempt(s.user(key), "POST", "/commerce/promotions/redeem", {
			code: "WELCOME2026",
		});
	}

	// Referral: the newest player was referred by u06.
	if ((await ReferralModel.estimatedDocumentCount()) === 0) {
		await s.attempt(s.user("u35"), "POST", "/core/referrals/claim", {
			code: s.user("u06").steamId,
		});
	}

	// Gem exchange: stock, sell gems for credits.
	const stock = await s.attempt<
		Record<"key" | "refined", { quantity: number }>
	>(root, "GET", "/commerce/admin/stock");
	await s.attempt(root, "PUT", "/commerce/admin/stock", {
		priceCents: 6,
		quantity: 40,
		seenQuantity: stock?.refined.quantity ?? 0,
		type: "refined",
	});
	await s.attempt(root, "PUT", "/commerce/admin/stock", {
		priceCents: 180,
		quantity: 12,
		seenQuantity: stock?.key.quantity ?? 0,
		type: "key",
	});
	await s.attempt(s.user("u07"), "POST", "/commerce/exchange/sell", {
		gems: 300,
	});

	// Titan+ via keys (only when TRADEBOT_ENABLED; 503 otherwise).
	await s.request(s.user("u10"), "POST", "/tradebot/orders", { months: 1 });

	// Notifications: half the players have read everything.
	for (const [i, u] of s.players.entries()) {
		if (i % 2 === 0) {
			await s.attempt(u, "POST", "/core/notifications/read", { all: true });
		}
	}
}
