// Made-up sample data for every template: the admin preview, the test send
// and the template tests. No real player, order or address, but the shapes,
// item names, icons and art are the ones the site really ships, so a preview
// looks like the real mail.
import { RELEASES_URL } from "@hype/contracts/release-notes";
import type { EmailKind } from "../types";
import type { EmailContext } from "./layout";

export const SAMPLE_CONTEXT: EmailContext = {
	locale: "en",
	name: "Sample Player",
	unsubscribeUrl: "https://titan.example.com/email/unsubscribe?t=sample-token",
};

/** Steam's own default avatar (avatarfull). */
const STEAM_AVATAR =
	"https://avatars.steamstatic.com/fef49e7fa7e1997310d705b2a6158ff8dc1cdfeb_full.jpg";

/** Valve's public example SteamID64 (Steam Web API docs). */
const SAMPLE_STEAM_ID = "76561197960287930";

export const SAMPLE_DATA: Readonly<Record<EmailKind, Record<string, unknown>>> =
	{
		"account-deleted": { deletedAt: "2026-12-25T03:00:00.000Z" },
		"appeal-result": { ticketNumber: 1042 },
		"ban-notice": {
			expiresAt: "2026-12-14T00:00:00.000Z",
			reason: "Mic spam after two warnings",
		},
		birthday: {
			avatarUrl: STEAM_AVATAR,
			hatName: "Confetti Cone",
			joinedAt: "2023-11-02T00:00:00.000Z",
			stats: {
				hours: 412,
				kills: 9184,
				level: 27,
				roundsWon: 1306,
				topMap: { hours: 96, name: "pl_upward", rounds: 540 },
				xp: 48_210,
			},
			year: 2026,
			yearsOnTitan: 3,
		},
		"gift-received": {
			fromAvatarUrl: STEAM_AVATAR,
			fromName: "Another Player",
			items: [
				{
					imageUrl: "/assets/images/items/consumables/anomaly.png",
					name: "Anomaly",
					quality: "Legendary",
				},
				{
					imageUrl: "/assets/images/items/consumables/space_warp.png",
					name: "Space Warp",
					quality: "Epic",
				},
			],
		},
		"daily-digest": {
			sections: [
				{
					category: "trading",
					count: 2,
					items: [
						"Another Player sent you a trade offer",
						"Your trade with Another Player went through",
					],
				},
				{
					category: "forum",
					count: 7,
					items: [
						"New reply in Winter update feedback",
						"Another Player quoted you in Best maps of 2026",
						"New reply in Looking for a trade partner",
						"Another Player liked your post",
						"New reply in Winter update feedback",
					],
				},
			],
		},
		"market-sold": {
			feeCents: 250,
			imageUrl: "/assets/images/items/consumables/eternal_midnight.png",
			itemLabel: "Eternal Midnight",
			listingId: "6b17c15ec0fdef37b62ce3e9",
			netCents: 9650,
			priceCents: 9900,
			quality: "Epic",
			soldAt: "2026-12-11T14:20:00.000Z",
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
			steamId: SAMPLE_STEAM_ID,
			topServer: { name: "TITAN | Trade #1", seconds: 90_000 },
			xpGained: 24_500,
		},
		news: {
			body: "The winter update is live.\n\nNew maps, a fresh season and the gift shop sale run until the end of the month.",
			image: null,
			link: { label: "See what's new", url: RELEASES_URL },
			title: "The winter update is here",
		},
		receipt: {
			amountCents: 499,
			currency: "usd",
			orderId: "a4c1e7d2-5b8f-4e3a-9c61-2f0d8b7e4a19",
			paidAt: "2026-11-29T08:00:00.000Z",
			productArt: "titan-plus-pass",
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
		"sign-in-link": {
			expiresInMinutes: 15,
			token: "SampleSignInLinkToken000000000000000000000000000",
		},
		"ticket-reply": {
			closed: false,
			excerpt:
				"Thanks for the trade ID. The Anomaly is back in your inventory now, and the trade that ate it is fixed.",
			staffName: "Titan staff",
			subject: "Missing item after trade",
			ticketNumber: 1043,
		},
		"titan-birthday": {
			avatarUrl: STEAM_AVATAR,
			hatName: "Founders' Topper",
			joinedAt: "2023-11-02T00:00:00.000Z",
			stats: { countries: 64, hours: 318_450, players: 48_210, rounds: 96_340 },
			year: 2027,
		},
		"trade-completed": {
			acceptedAt: "2026-12-11T16:05:00.000Z",
			gave: [
				{
					imageUrl: "/assets/images/tradingcards/series1/engineer.png",
					name: "Trading Card Series 1: Engineer",
					quality: "Rare",
					serial: 20_417,
				},
				{ amount: 1500, currency: "credits" },
			],
			got: [
				{
					imageUrl: "/assets/images/items/consumables/quest_alter.png",
					name: "Quest Alter",
					quality: "Legendary",
					serial: 18_302,
				},
			],
			offerId: "6b17c15ec0fdef37b62ce394",
			partnerAvatarUrl: STEAM_AVATAR,
			partnerName: "Another Player",
			partnerSteamId: SAMPLE_STEAM_ID,
			sentAt: "2026-12-10T09:30:00.000Z",
			tradeRef: "2CE394",
		},
		"trade-offer": {
			asked: [
				{
					imageUrl: "/assets/images/tradingcards/series1/engineer.png",
					name: "Trading Card Series 1: Engineer",
					quality: "Rare",
					serial: 20_417,
				},
				{
					imageUrl: "/assets/images/items/consumables/space_warp.png",
					name: "Space Warp",
					quality: "Epic",
					serial: 19_655,
				},
			],
			expiresAt: "2026-12-24T09:30:00.000Z",
			offerId: "6b17c15ec0fdef37b62ce394",
			offered: [
				{
					imageUrl: "/assets/images/items/consumables/quest_alter.png",
					name: "Quest Alter",
					quality: "Legendary",
					serial: 18_302,
				},
				{ amount: 250, currency: "gems" },
			],
			partnerAvatarUrl: STEAM_AVATAR,
			partnerName: "Another Player",
			partnerSteamId: SAMPLE_STEAM_ID,
			sentAt: "2026-12-10T09:30:00.000Z",
			tradeRef: "2CE394",
		},
		"two-step-setup": { code: "KM7QP-4XTRW", expiresInMinutes: 15 },
		"verify-address": { code: "482913", expiresInMinutes: 15 },
	};
