// Made-up sample data for every template: the admin preview, the test send
// and the template tests. No real player, order or address.
import type { EmailKind } from "../types";
import type { EmailContext } from "./layout";

export const SAMPLE_CONTEXT: EmailContext = {
	locale: "en",
	name: "Sample Player",
	unsubscribeUrl: "https://titan.example.com/email/unsubscribe?t=sample-token",
};

export const SAMPLE_DATA: Readonly<Record<EmailKind, Record<string, unknown>>> =
	{
		"appeal-result": { ticketNumber: 1042 },
		"ban-notice": {
			expiresAt: "2026-12-14T00:00:00.000Z",
			reason: "Sample reason: mic spam after warnings",
		},
		birthday: { years: 3 },
		"gift-received": {
			fromName: "Another Player",
			items: ["Unusual Team Captain", "Mann Co. Supply Crate Key"],
		},
		"market-sold": {
			itemLabel: "Strange Rocket Launcher",
			listingId: "000000000000000000000001",
			priceCents: 1250,
		},
		"monthly-recap": {
			creditsEarnedCents: 48_250,
			kills: 1312,
			level: 27,
			levelsGained: 1,
			month: "2026-11",
			playSeconds: 151_200,
			previous: {
				creditsEarnedCents: 40_100,
				playSeconds: 126_000,
				xpGained: 21_000,
			},
			ranks: [
				{ board: "xp", label: "", rank: 412 },
				{ board: "country", label: "Singapore", rank: 9 },
			],
			season: {
				badges: ["Season 1 top 100", "Season 1 level 15"],
				level: 18,
				name: "Season 1",
				number: 1,
				players: 2380,
				rank: 87,
				xp: 24_500,
			},
			steamId: "76561197960287930",
			topServer: { name: "TITAN | Trade #1", seconds: 90_000 },
			xpGained: 24_500,
		},
		news: {
			body: "The winter update is live.\n\nNew maps, a fresh season and the gift shop sale run until the end of the month.",
			link: { label: "Read the patch notes", url: "/patches" },
			title: "The winter update is here",
		},
		receipt: {
			amountCents: 499,
			currency: "usd",
			orderId: "sample-order-0001",
			paidAt: "2026-11-29T08:00:00.000Z",
			productName: "Titan+ (1 month)",
		},
		"season-result": {
			badges: ["Season 1 top 100"],
			level: 18,
			name: "Season 1",
			number: 1,
			players: 2380,
			rank: 87,
			xp: 24_500,
		},
		"ticket-reply": {
			closed: false,
			subject: "Missing item after trade",
			ticketNumber: 1043,
		},
		"trade-completed": {
			offerId: "000000000000000000000002",
			partnerName: "Another Player",
		},
		"verify-address": { code: "482913", expiresInMinutes: 15 },
	};
