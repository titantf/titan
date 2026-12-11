// Work package: casino. Legacy MySQL table map, split from ./casino.
/* -------------------------------------------------------------------------- */
/* Legacy table map (migration tooling)                                        */
/* -------------------------------------------------------------------------- */
/**
 * Conversions the migration tool must apply:
 * - Steam3 `[U:1:N]` steamids → SteamID64 (`steamId`) and → User `_id` (`userId`/`winnerId`/`hostId`).
 *   Winner '0' / '' → unset.
 * - unix INT timestamps → Date.
 * - DECIMAL dollars → integer cents (`pot`, `price`).
 * - `id` → `legacyId` AND `number` for safes/lotteries/giveaways (round number shown to users).
 * - `ended` ints → status enums: breakthesafe 0/1/2 → active/unlocked/exploded; lottery 0/>0 → open/drawn;
 *   giveaway 0/1 → active/ended.
 * - legacy lotteries/giveaways (and three safes) have no seeds: imported documents leave
 *   clientSeed/serverSeed/serverSeedHash unset (`exemptLegacy`); legacy draws were not provably fair.
 *   lottery.drawAt = next Sunday 00:00 +0800 after `date` for imported rows (the old site's clock; new lotteries draw at 00:00 UTC); giveaway.endsAt = date + length.
 * - breakthesafe_entry: duplicate (safe, code) rows must be de-duplicated (keep lowest id).
 * - After import, set casino_counters "seq:safe"/"seq:lottery"/"seq:giveaway" to MAX(id) and
 *   "bts_tried" to bts_tried.tried; recompute attemptCount/ticketCount/entryCount/itemCount.
 */
export const casinoLegacyTableMap = {
	breakthesafe: {
		collection: "casino_safes",
		fields: {
			code: "code",
			date: "startedAt",
			end: "endedAt",
			ended: "status",
			hash: "hash",
			id: "legacyId", // also copied to `number`
			pot: "pot",
			public_seed: "publicSeed",
			server_seed: "serverSeed",
			winner: "winnerId", // + winnerSteamId
		},
		model: "Safe",
		refs: { winner: "User" },
	},
	breakthesafe_entry: {
		collection: "casino_safe_attempts",
		fields: {
			code: "code",
			date: "createdAt",
			id: "legacyId",
			safe: "safeId",
			steamid: "userId", // + steamId
		},
		model: "SafeAttempt",
		refs: { safe: "Safe", steamid: "User" },
	},
	bts_tried: {
		collection: "casino_counters",
		fields: {
			tried: "value", // single row → { key: "bts_tried", value: tried }
		},
		model: "CasinoCounter",
		refs: {},
	},
	giveaway: {
		collection: "casino_giveaways",
		fields: {
			date: "startedAt", // endsAt = date + length
			end: "endedAt",
			ended: "status",
			entries: "maxEntries",
			id: "legacyId", // also copied to `number`
			length: "durationSec",
			message: "message", // strip legacy slash-escaping
			steamid: "hostId", // + hostSteamId
			sum: "pot",
			title: "title", // strip legacy slash-escaping
			winner: "winnerId", // + winnerSteamId; returnedToHost = (winner == steamid)
		},
		model: "Giveaway",
		refs: { steamid: "User", winner: "User" },
	},
	giveaway_entry: {
		collection: "casino_giveaway_entries",
		fields: {
			date: "createdAt",
			giveaway: "giveawayId",
			id: "legacyId",
			steamid: "userId", // + steamId
		},
		model: "GiveawayEntry",
		refs: { giveaway: "Giveaway", steamid: "User" },
	},
	giveaway_item: {
		collection: "casino_giveaway_items",
		fields: {
			date: "createdAt",
			giveaway: "giveawayId",
			id: "legacyId",
			id_of_item: "bankItemId", // price snapshot from store_items.item_price
			steamid: "userId", // + steamId
		},
		model: "GiveawayItem",
		refs: { giveaway: "Giveaway", id_of_item: "BankItem", steamid: "User" },
	},
	lottery: {
		collection: "casino_lotteries",
		fields: {
			date: "startedAt", // drawAt = next Sunday after date
			end: "endedAt",
			ended: "status",
			id: "legacyId", // also copied to `number`
			sum: "pot",
			winner: "winnerId", // + winnerSteamId
		},
		model: "Lottery",
		refs: { winner: "User" },
	},
	lottery_item: {
		collection: "casino_lottery_items",
		fields: {
			date: "createdAt",
			id: "legacyId",
			id_of_item: "bankItemId", // price snapshot from store_items.item_price
			lottery: "lotteryId",
			steamid: "userId", // + steamId
		},
		model: "LotteryItem",
		refs: { id_of_item: "BankItem", lottery: "Lottery", steamid: "User" },
	},
	lottery_ticket: {
		collection: "casino_lottery_tickets",
		fields: {
			date: "createdAt",
			id: "legacyId",
			lottery: "lotteryId",
			steamid: "userId", // + steamId
			ticket: "ticket",
		},
		model: "LotteryTicket",
		refs: { lottery: "Lottery", steamid: "User" },
	},
} as const;
