// One-time data step (titantf/titan#144): the seasonal events the site itself
// proves, so /events/seasonal opens with something true on it. Dates and
// rewards come from the code that runs each event (flair-item.ts,
// lunar-new-year.ts, flair-titan-birthday.ts, the Halloween event of the game
// servers, the 2026 Gathering page) or, for Season of Horror, from its own
// announcement. Everything else is for staff to add in the admin panel. A
// marker in `data_migrations` makes a re-run a no-op, so what staff change or
// delete stays that way (job `seed-seasonal-events`, jobs/pkg-events.ts).
import { CHRISTMAS_2026 } from "@hype/contracts/flair-item";
import {
	titanBirthdayEnd,
	titanBirthdayEvent,
	titanBirthdayStart,
} from "@hype/contracts/flair-titan-birthday";
import type { SeasonalEventValues } from "@hype/contracts/seasonal-events";
import { mongoose, SeasonalEventModel } from "@hype/db";

export const SEASONAL_SEED_MIGRATION_ID = "seasonal-events-144";

export const SEASONAL_SEED: readonly SeasonalEventValues[] = [
	{
		banner: "/landing/celebrations.webp",
		endsAt: new Date(CHRISTMAS_2026.until),
		kind: "smissmas",
		links: [
			{ href: "/advent", label: "Advent calendar" },
			{ href: "/secret-santa", label: "Secret Santa" },
		],
		published: true,
		rewards: [
			"1 year of Titan+ for finishing all five Smissmas goals.",
			"A door a day from 1 to 25 December on the Advent calendar, with 1 month of Titan+ behind door 25.",
			"A gift from another player in Secret Santa, opened on 25 December.",
		],
		startsAt: new Date(CHRISTMAS_2026.from),
		summary:
			"Snow on the site, an Advent calendar, a gift exchange and five Smissmas goals to finish on our servers.",
		title: "Smissmas 2026",
	},
	{
		// Empty: the page draws its red packet card for this kind.
		banner: "",
		endsAt: new Date(Date.UTC(2027, 1, 21)),
		kind: "lunar-new-year",
		links: [],
		published: true,
		rewards: [
			"A free Red Packet with a random amount of credits for every player with 5 hours on Titan servers.",
		],
		startsAt: new Date(Date.UTC(2027, 1, 6)),
		summary:
			"Fifteen days to welcome the Year of the Goat, with a red packet for our players.",
		title: "Lunar New Year 2027",
	},
	{
		banner: "/landing/scenes/halloween.webp",
		endsAt: new Date(Date.UTC(2027, 10, 8)),
		kind: "halloween",
		links: [
			{ href: "/docs/servers/in-game-events", label: "How it works in game" },
		],
		published: true,
		rewards: [
			"300 XP for every player on the server each time MONOCULUS or Merasmus falls on an Orange map.",
			"Halloween contracts on the Contract market.",
		],
		startsAt: new Date(Date.UTC(2027, 9, 1)),
		summary:
			"Spells, skeletons and crumpkins come to the servers, and bosses turn up on Orange maps.",
		title: "Halloween 2027",
	},
	{
		banner: "/landing/scenes/veterans.webp",
		endsAt: new Date(titanBirthdayEnd(2027)),
		kind: "anniversary",
		links: [],
		published: true,
		rewards: [
			"That year's Titan birthday hat, yours for good, for opening your flair during the week.",
		],
		startsAt: new Date(titanBirthdayStart(2027)),
		summary:
			"Titan was founded on 10 November 2015. Its birthday week comes round every year.",
		title: titanBirthdayEvent(2027),
	},
	{
		banner: "/landing/scenes/line-up.webp",
		endsAt: new Date(Date.UTC(2026, 11, 20, 13)),
		kind: "other",
		links: [{ href: "/thanks", label: "See who was there" }],
		published: true,
		rewards: [],
		startsAt: new Date(Date.UTC(2026, 11, 20, 11, 45)),
		summary:
			"The community got together on our servers. The page remembers everyone who came.",
		title: "2026 Gathering",
	},
	{
		banner: "/servers/covers/slender.webp",
		endsAt: new Date(Date.UTC(2022, 11, 1)),
		kind: "other",
		links: [],
		published: true,
		rewards: [],
		startsAt: new Date(Date.UTC(2022, 7, 10)),
		summary: "Slender Fortress came back to our servers for a limited time.",
		title: "Season of Horror",
	},
];

interface MigrationMarker {
	_id: string;
	at: Date;
	changed: number;
}

const markers = () =>
	mongoose.connection.collection<MigrationMarker>("data_migrations");

/**
 * Add the events above once. Returns how many were added, or null when the
 * step ran before. Safe on two replicas at once: every write is an upsert
 * that only inserts.
 */
export async function seedSeasonalEventsOnce(): Promise<{
	changed: number;
} | null> {
	if (await markers().findOne({ _id: SEASONAL_SEED_MIGRATION_ID })) {
		return null;
	}
	const results = await Promise.all(
		SEASONAL_SEED.map(({ startsAt, title, ...rest }) => {
			const onInsert: Record<string, unknown> = { ...rest };
			return SeasonalEventModel.updateOne(
				{ startsAt, title },
				{ $setOnInsert: onInsert },
				{ upsert: true }
			);
		})
	);
	const changed = results.reduce((sum, r) => sum + r.upsertedCount, 0);
	await markers().updateOne(
		{ _id: SEASONAL_SEED_MIGRATION_ID },
		{ $setOnInsert: { at: new Date(), changed } },
		{ upsert: true }
	);
	return { changed };
}
