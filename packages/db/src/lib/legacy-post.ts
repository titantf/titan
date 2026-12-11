/**
 * The one parser of legacy system posts (`post.type` 1..17): the raw
 * `post.message` the PHP site wrote becomes the structured `payload` the
 * activity feed renders (describeSystemPost in apps/server). Used by the
 * importer's `post` rule and the payload backfill (packages/migrate) and
 * re-exported by apps/server/src/services/social/system-posts.ts.
 *
 * Only values the message holds are set: a part that is empty or not the
 * expected number is left out, never replaced by a guess. Names and values
 * held by other legacy tables (the safe's code, a giveaway's title, a
 * player's name) are filled by the importer from the imported documents
 * (packages/migrate/src/post-payload-refs.ts).
 *
 * Message formats, with the PHP file that wrote them (titan.tf/Website):
 *
 * | type | kind                          | message                                  | writer                                         |
 * | ---- | ----------------------------- | ---------------------------------------- | ---------------------------------------------- |
 * | 1    | lfg                           | title////description////players////party | lfg.php                                        |
 * | 2    | daily_raid                    | game mode                                | dailyraid.php                                  |
 * | 3    | safe_new                      | breakthesafe.id of the new safe          | try_key.php                                    |
 * | 4    | safe_unlocked                 | breakthesafe.id                          | try_key.php                                    |
 * | 5    | safe_exploded                 | breakthesafe.id                          | increment_breakthesafe.php, try_key.php        |
 * | 6    | safe_status                   | safeId////pot////attempts                | safe_report.php                                |
 * | 7    | lottery_status                | lotteryId////sum////tickets              | lottery_report.php                             |
 * | 8    | lottery_winner                | winner////sum////lotteryId////ticket     | draw_lottery.php                               |
 * | 9    | blog                          | blog.id                                  | blog.php, calendar.php                         |
 * | 10   | patch                         | patch.id                                 | patch.php                                      |
 * | 11   | giveaway                      | giveaway.id                              | new_giveaway.php                               |
 * | 12   | marriage                      | accepterSteam3,proposerSteam3            | couple.sp (game plugin)                        |
 * | 13   | mystery_box                   | mysterybox.id                            | new_mysterybox.php                             |
 * | 14   | plus_donation                 | amountSgd,months                         | edit.php                                       |
 * | 15   | lottery_contribution          | items,valueSgd                           | contribute_items.php                           |
 * | 16   | community_challenge_started   | challenge_community_inventory.id         | communitychallenge_refresh.php                 |
 * | 17   | community_challenge_completed | challenge_community_inventory.id         | communitychallenge_complete.php                |
 *
 * The lottery winner is a Steam3 id, "0" when nobody won, or (rows of the
 * first draws) the winner's name as text.
 */
import type { PostKind } from "../models/social";
import { unescapeLegacy } from "./legacy-text";
import { tryToSteamId64 } from "./steamid";
import { toCents } from "./wallet";

const SEP = "////";

/**
 * Steam2, Steam3 (with or without brackets, as steamid.ts reads it) or a
 * 17-digit SteamID64: the shapes legacy stored a player in.
 */
const STEAM_ID_RE =
	/^(?:[Ss][Tt][Ee][Aa][Mm]_[0-5]:[01]:\d+|\[?[Uu]:1:\d+\]?|\d{17})$/u;
const INT_RE = /^\d+$/u;
const DECIMAL_RE = /^\d+(?:\.\d+)?$/u;

/** Trimmed part, or undefined when empty. */
const part = (value: string | undefined): string | undefined => {
	const text = value?.trim();
	return text ? text : undefined;
};

/** Whole non-negative number, or undefined. */
const int = (value: string | undefined): number | undefined => {
	const text = part(value);
	return text !== undefined && INT_RE.test(text) ? Number(text) : undefined;
};

/** Non-negative decimal (legacy dollars), or undefined. */
const decimal = (value: string | undefined): number | undefined => {
	const text = part(value);
	return text !== undefined && DECIMAL_RE.test(text) ? Number(text) : undefined;
};

/** Unescaped legacy text, or undefined when empty. */
const text = (value: string | undefined): string | undefined =>
	part(unescapeLegacy(value ?? "") as string);

/** A legacy player id as SteamID64, or undefined when it is not one. */
export const legacySteamId64 = (
	value: string | undefined
): string | undefined => {
	const id = part(value);
	return id && STEAM_ID_RE.test(id)
		? (tryToSteamId64(id) ?? undefined)
		: undefined;
};

/** The digits of a numeric id, or undefined. */
const digits = (value: string | undefined): string | undefined =>
	int(value) === undefined ? undefined : part(value);

const cents = (value: string | undefined): number | undefined => {
	const dollars = decimal(value);
	return dollars === undefined ? undefined : toCents(dollars);
};

/** The object without its undefined values. */
function compact(fields: Record<string, unknown>): Record<string, unknown> {
	return Object.fromEntries(
		Object.entries(fields).filter(([, v]) => v !== undefined)
	);
}

/** Lottery draw: a SteamID, "0" (nobody won) or a name written as text. */
function lotteryWinner(value: string | undefined): Record<string, unknown> {
	const winner = part(value);
	if (winner === undefined || winner === "0") {
		return {};
	}
	const steamId = legacySteamId64(winner);
	if (steamId) {
		return { winnerSteamId: steamId, won: true };
	}
	// Digits that are no SteamID: the PHP page looked them up as one and
	// found nobody, so the draw had a winner whose name is not known.
	if (INT_RE.test(winner)) {
		return { won: true };
	}
	return { winnerName: text(winner), won: true };
}

/**
 * Parse a legacy `post.message` of a system kind into a structured payload.
 * Returns undefined for `user` (and `news`, which legacy never wrote).
 */
export function parseLegacyPostPayload(
	kind: PostKind,
	message: string | null | undefined
): Record<string, unknown> | undefined {
	const raw = message ?? "";
	const parts = raw.split(SEP);
	const csv = raw.split(",");
	switch (kind) {
		case "lfg":
			return compact({
				description: text(parts[1]),
				legacyPartyId: int(parts[3]),
				partyName: text(parts[0]),
				playersNeeded: int(parts[2]),
			});
		case "daily_raid":
			return compact({ gamemode: text(raw) });
		case "safe_new":
		case "safe_unlocked":
		case "safe_exploded":
			return compact({ safeNumber: int(raw) });
		case "safe_status":
			return compact({
				attempts: int(parts[2]),
				potCents: cents(parts[1]),
				safeNumber: int(parts[0]),
			});
		case "lottery_status":
			return compact({
				lotteryId: digits(parts[0]),
				sumCents: cents(parts[1]),
				tickets: int(parts[2]),
			});
		case "lottery_winner":
			return compact({
				lotteryId: digits(parts[2]),
				sumCents: cents(parts[1]),
				ticket: int(parts[3]),
				...lotteryWinner(parts[0]),
			});
		case "blog":
			return compact({ legacyBlogId: int(raw) });
		case "patch":
			return compact({ legacyPatchId: int(raw) });
		case "giveaway":
			return compact({ giveawayId: digits(raw) });
		case "marriage":
			return compact({
				accepterSteamId: legacySteamId64(csv[0]),
				proposerSteamId: legacySteamId64(csv[1]),
			});
		case "mystery_box":
			return compact({ legacyBoxId: int(raw) });
		case "plus_donation":
			return compact({ amountSgd: decimal(csv[0]), months: int(csv[1]) });
		case "lottery_contribution":
			return compact({ items: int(csv[0]), valueSgd: decimal(csv[1]) });
		case "community_challenge_started":
		case "community_challenge_completed":
			return compact({ legacyWeekId: int(raw) });
		default:
			return;
	}
}
