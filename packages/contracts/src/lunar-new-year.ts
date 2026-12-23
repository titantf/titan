// Lunar New Year red packets (titantf/titan#187). On the Lunar New Year,
// for the fifteen days up to and including the Lantern Festival, every
// player with RED_PACKET_PLAY_SECONDS of play on Titan servers can take one
// free Red Packet a year. Opened from the inventory, it pays a random amount
// of credits from the table below; unopened, it is an ordinary inventory
// item, so it can be given to another player (a gift-only trade offer, a
// birthday gift, Secret Santa) like any other.
//
// The draw is fair: every opening is one independent draw from the secure,
// unbiased RNG (`randomInt` of @hype/db/lib/fair) over the published weights,
// and the item's description states the odds. Nothing about the player or
// the packet changes them.
//
// Each year needs its date: `lunarNewYearFor` returns null for a year without
// one, and the contracts test "the next Lunar New Year has a date" fails a
// year ahead, so the team gets a red check long before a festival is missed.

const DAY_MS = 86_400_000;

/** How long the festival runs: New Year's Day to the Lantern Festival (15th day). */
export const LUNAR_NEW_YEAR_DAYS = 15;

/** Total play an account needs before it can take a red packet: 5 hours. */
export const RED_PACKET_PLAY_SECONDS = 5 * 3600;

/** The red packet's catalogue item. */
export const RED_PACKET_FUNCTION = "Item_RedPacket";
/** Legacy id, clear of the consumables (3990-4016) and the meme sounds (4040-4045). */
export const RED_PACKET_LEGACY_ID = 4030;
/** Titan's own picture, served from apps/web/public. */
export const RED_PACKET_IMAGE = "art/items/red-packet.webp";
export const RED_PACKET_NAME = "Red Packet";

interface LunarYear {
	/** The year's animal, for the copy ("Year of the Goat"). */
	animal: string;
	/** New Year's Day: day of the month and month (1 to 12). */
	day: number;
	month: number;
	year: number;
}

/** New Year's Day of each year (the Chinese calendar, the day in China). */
const YEARS: readonly LunarYear[] = [
	{ animal: "Goat", day: 6, month: 2, year: 2027 },
	{ animal: "Monkey", day: 26, month: 1, year: 2028 },
	{ animal: "Rooster", day: 13, month: 2, year: 2029 },
	{ animal: "Dog", day: 3, month: 2, year: 2030 },
];

/** Years with a Lunar New Year date, oldest first. */
export const LUNAR_NEW_YEAR_YEARS: readonly number[] = YEARS.map((y) => y.year);

/** First moment (UTC) of the festival in `year`, or null for a year without a date. */
export function lunarNewYearStart(year: number): number | null {
	const entry = YEARS.find((y) => y.year === year);
	return entry ? Date.UTC(entry.year, entry.month - 1, entry.day) : null;
}

/** First moment (UTC) after the festival of `year`, or null. */
export function lunarNewYearEnd(year: number): number | null {
	const start = lunarNewYearStart(year);
	return start === null ? null : start + LUNAR_NEW_YEAR_DAYS * DAY_MS;
}

export interface LunarNewYear {
	animal: string;
	/** First moment of New Year's Day (UTC ms). */
	since: number;
	/** First moment after the Lantern Festival (UTC ms). */
	until: number;
	year: number;
}

/** The festival of `year`, or null for a year without a date. */
export function lunarNewYearFor(year: number): LunarNewYear | null {
	const entry = YEARS.find((y) => y.year === year);
	const since = lunarNewYearStart(year);
	const until = lunarNewYearEnd(year);
	return entry && since !== null && until !== null
		? { animal: entry.animal, since, until, year }
		: null;
}

/** The festival running at `now` (UTC), or null outside it. */
export function lunarNewYearNow(now: number): LunarNewYear | null {
	const festival = lunarNewYearFor(new Date(now).getUTCFullYear());
	return festival && now >= festival.since && now < festival.until
		? festival
		: null;
}

/** The ItemClaim set of a year's free red packet ("red-packet-2027"). */
export const redPacketClaimSet = (year: number): string => `red-packet-${year}`;

/** One line of the odds table: `weight` in RED_PACKET_WEIGHT_TOTAL. */
export interface RedPacketPrize {
	/** Credits, integer cents. */
	cents: number;
	weight: number;
}

/**
 * What a red packet can hold, lucky numbers only (8 for wealth, 6 for things
 * going smoothly; never a 4). Weights out of 100, so each is a percentage.
 */
export const RED_PACKET_PRIZES: readonly RedPacketPrize[] = [
	{ cents: 88, weight: 30 },
	{ cents: 168, weight: 30 },
	{ cents: 288, weight: 20 },
	{ cents: 666, weight: 12 },
	{ cents: 888, weight: 6 },
	{ cents: 1888, weight: 2 },
];

export const RED_PACKET_WEIGHT_TOTAL = RED_PACKET_PRIZES.reduce(
	(sum, p) => sum + p.weight,
	0
);

/**
 * The prize for a draw `roll` in [0, RED_PACKET_WEIGHT_TOTAL): each prize
 * owns `weight` consecutive values. Pass a uniform, unbiased integer.
 */
export function redPacketPrize(roll: number): number {
	if (
		!Number.isSafeInteger(roll) ||
		roll < 0 ||
		roll >= RED_PACKET_WEIGHT_TOTAL
	) {
		throw new RangeError(`redPacketPrize: roll ${roll} out of range`);
	}
	let left = roll;
	for (const prize of RED_PACKET_PRIZES) {
		if (left < prize.weight) {
			return prize.cents;
		}
		left -= prize.weight;
	}
	// Unreachable: the weights add up to RED_PACKET_WEIGHT_TOTAL.
	throw new RangeError("redPacketPrize: weights out of step");
}

/** "$0.88", "$18.88". */
export const formatCredits = (cents: number): string =>
	`$${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, "0")}`;

/** The odds as the item and the banner state them: "$0.88 (30%), ...". */
export const RED_PACKET_ODDS_TEXT = RED_PACKET_PRIZES.map(
	(p) =>
		`${formatCredits(p.cents)} (${Math.round((p.weight / RED_PACKET_WEIGHT_TOTAL) * 100)}%)`
).join(", ");

/** The catalogue description of the red packet. */
export const RED_PACKET_DESCRIPTION = `A Lunar New Year red packet. Open it from your inventory on titan.tf for a random amount of credits: ${RED_PACKET_ODDS_TEXT}. Every opening is a fair, independent draw. Keep it, open it or give it to another player. Every player with ${RED_PACKET_PLAY_SECONDS / 3600} hours on Titan servers gets one free red packet each Lunar New Year.`;
