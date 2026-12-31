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
import { ChallengeSetModel, mongoose, SeasonalEventModel } from "@hype/db";

export const SEASONAL_SEED_MIGRATION_ID = "seasonal-events-144";
export const SMISSMAS_CAMPAIGN_MIGRATION_ID = "seasonal-smissmas-campaign-1892";

export const NEW_YEAR_MIGRATION_ID = "seasonal-new-year-2027";
export const NEW_YEAR_PICTURE_MIGRATION_ID = "seasonal-new-year-picture";
export const PET_WEEK_MIGRATION_ID = "seasonal-pet-week-2027-01";
export const SMISSMAS_SNOW_MIGRATION_ID = "seasonal-smissmas-snow";
export const SMISSMAS_CLOSED_MIGRATION_ID = "seasonal-smissmas-closed-rewards";
export const SMISSMAS_OPEN_MIGRATION_ID = "seasonal-smissmas-campaign-by-id";

const SMISSMAS_CAMPAIGN = {
	href: "/contracts/campaign",
	label: "Smissmas campaign",
};

/** Rewards Smissmas 2026 was first saved with, over since Christmas. */
export const CLOSED_SMISSMAS_REWARDS = [
	"A door a day from 1 to 25 December on the Advent calendar, with 1 month of Titan+ behind door 25.",
	"A gift from another player in Secret Santa, opened on 25 December.",
];

export const SEASONAL_SEED: readonly SeasonalEventValues[] = [
	{
		banner: "/landing/celebrations.webp",
		endsAt: new Date(CHRISTMAS_2026.until),
		kind: "smissmas",
		links: [
			{ href: "/advent", label: "Advent calendar" },
			{ href: "/secret-santa", label: "Secret Santa" },
			SMISSMAS_CAMPAIGN,
		],
		published: true,
		rewards: ["1 year of Titan+ for finishing all five Smissmas goals."],
		startsAt: new Date(CHRISTMAS_2026.from),
		summary:
			"Snow on the site until 15 January, an Advent calendar, a gift exchange and five Smissmas goals to finish on our servers.",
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

/**
 * New Year 2027 (#1684), with the dates and rewards of its campaign. It came
 * after the first events were added, so it has a step of its own.
 */
export const NEW_YEAR_EVENT: SeasonalEventValues = {
	banner: "/art/challenges/winter/new-year-2027.webp",
	endsAt: new Date(Date.UTC(2027, 0, 2, 16)),
	kind: "other",
	links: [
		{
			href: "/contracts/campaign?show=all&q=New%20Year%202027",
			label: "New Year campaign",
		},
	],
	published: true,
	rewards: [
		"Confetti for your profile, 3 Party Poppers, a Party Pack, 20,000 XP and 1,000 Gems for finishing the New Year campaign.",
	],
	startsAt: new Date(Date.UTC(2026, 11, 30, 16)),
	summary:
		"Midnight goes round the world one time zone at a time, with fireworks on our servers every hour from 10:00 UTC on 31 December to 12:00 UTC on 1 January.",
	title: "New Year 2027",
};

/** Pet Week (#2592), with the dates and rewards of its campaign. */
export const PET_WEEK_EVENT: SeasonalEventValues = {
	banner: "/art/pets/pet-week.webp",
	endsAt: new Date(Date.UTC(2027, 0, 9, 16)),
	kind: "other",
	links: [
		{
			href: "/contracts/campaign?show=all&q=Pet%20Week",
			label: "Pet Week campaign",
		},
		{ href: "/pets", label: "Petdex" },
		{ href: "/docs/economy/pets", label: "How pets work" },
	],
	published: true,
	rewards: [
		"A Common Pet Egg for playing 2 hours on any server.",
		"10,000 XP, 500 Gems and 2 Robo-Sandvich for your pet for finishing all four goals.",
	],
	startsAt: new Date(Date.UTC(2027, 0, 2, 16)),
	summary:
		"A week for pets. Play to get an egg, hatch it, take your pet into the game and feed it. Players without a pet can finish everything too.",
	title: "Pet Week",
};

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

/**
 * The Smissmas of 2026 was added without a link to its campaign (#1892). Adds
 * it once, so a link that staff take away again stays away. Null when the step
 * ran before.
 */
export async function linkSmissmasCampaignOnce(): Promise<{
	changed: number;
} | null> {
	if (await markers().findOne({ _id: SMISSMAS_CAMPAIGN_MIGRATION_ID })) {
		return null;
	}
	const { modifiedCount: changed } = await SeasonalEventModel.updateOne(
		{
			kind: "smissmas",
			"links.href": { $ne: SMISSMAS_CAMPAIGN.href },
			startsAt: new Date(CHRISTMAS_2026.from),
		},
		{ $push: { links: SMISSMAS_CAMPAIGN } }
	);
	await markers().updateOne(
		{ _id: SMISSMAS_CAMPAIGN_MIGRATION_ID },
		{ $setOnInsert: { at: new Date(), changed } },
		{ upsert: true }
	);
	return { changed };
}

/** Runs a data step once, ever. Null when it ran before. */
async function once(
	_id: string,
	step: () => Promise<number>
): Promise<{ changed: number } | null> {
	if (await markers().findOne({ _id })) {
		return null;
	}
	const changed = await step();
	await markers().updateOne(
		{ _id },
		{ $setOnInsert: { at: new Date(), changed } },
		{ upsert: true }
	);
	return { changed };
}

/** Adds one event once: staff may change or delete it after that. */
const addOnce = (id: string, event: SeasonalEventValues) =>
	once(id, async () => {
		const { startsAt, title, ...rest } = event;
		const onInsert: Record<string, unknown> = { ...rest };
		const { upsertedCount } = await SeasonalEventModel.updateOne(
			{ startsAt, title },
			{ $setOnInsert: onInsert },
			{ upsert: true }
		);
		return upsertedCount;
	});

/** The general winter picture New Year 2027 was first saved with. */
export const FIRST_NEW_YEAR_PICTURE = "/landing/scenes/winter-trio.webp";

/**
 * New Year 2027 was saved with a general winter picture. Its event and its
 * campaign get their own, once; a picture that staff chose stays.
 */
export const drawNewYearOnce = () =>
	once(NEW_YEAR_PICTURE_MIGRATION_ID, async () => {
		const { banner, startsAt, title } = NEW_YEAR_EVENT;
		const [event, campaign] = await Promise.all([
			SeasonalEventModel.updateOne(
				{ banner: FIRST_NEW_YEAR_PICTURE, startsAt, title },
				{ $set: { banner } }
			),
			ChallengeSetModel.updateOne(
				{ image: FIRST_NEW_YEAR_PICTURE, seasonKey: "new-year-2027" },
				{ $set: { image: banner } }
			),
		]);
		return event.modifiedCount + campaign.modifiedCount;
	});

export const addNewYearEventOnce = () =>
	addOnce(NEW_YEAR_MIGRATION_ID, NEW_YEAR_EVENT);

export const addPetWeekEventOnce = () =>
	addOnce(PET_WEEK_MIGRATION_ID, PET_WEEK_EVENT);

const UNDATED_SNOW = /^Snow on the site, /;

/**
 * Smissmas runs to the end of February, but its snow stops on 15 January
 * (site/lib/seasonal-theme.ts): the saved text says so, once. The rest of what
 * staff wrote stays.
 */
export const dateSmissmasSnowOnce = () =>
	once(SMISSMAS_SNOW_MIGRATION_ID, async () => {
		const event = await SeasonalEventModel.findOne(
			{
				startsAt: new Date(CHRISTMAS_2026.from),
				summary: UNDATED_SNOW,
			},
			{ summary: 1 }
		).lean();
		if (!event) {
			return 0;
		}
		const summary = event.summary.replace(
			UNDATED_SNOW,
			"Snow on the site until 15 January, "
		);
		const { modifiedCount } = await SeasonalEventModel.updateOne(
			{ _id: event._id, summary: event.summary },
			{ $set: { summary } }
		);
		return modifiedCount;
	});

/**
 * Smissmas runs to the end of February, but the Advent doors and Secret Santa
 * closed at Christmas: the event stops offering them, once (#4050). The rest
 * of what staff wrote stays.
 */
export const dropClosedSmissmasRewardsOnce = () =>
	once(SMISSMAS_CLOSED_MIGRATION_ID, async () => {
		const { modifiedCount } = await SeasonalEventModel.updateOne(
			{ startsAt: new Date(CHRISTMAS_2026.from) },
			{ $pull: { rewards: { $in: CLOSED_SMISSMAS_REWARDS } } }
		);
		return modifiedCount;
	});

/**
 * "Smissmas campaign" opened the Campaign page, which starts at the campaign
 * that ends first: the Sleigh Run, then New Year. The link names its own
 * campaign now, once; a link that staff changed stays. Null when the step ran
 * before, or while the campaign is not made yet.
 */
export const openSmissmasCampaignOnce = async () => {
	const campaign = await ChallengeSetModel.findOne(
		{ seasonKey: "smissmas-2026" },
		{ _id: 1 }
	).lean();
	if (!campaign) {
		return null;
	}
	return await once(SMISSMAS_OPEN_MIGRATION_ID, async () => {
		const href = `${SMISSMAS_CAMPAIGN.href}?set=${String(campaign._id)}`;
		const { modifiedCount } = await SeasonalEventModel.updateOne(
			{
				"links.href": SMISSMAS_CAMPAIGN.href,
				startsAt: new Date(CHRISTMAS_2026.from),
			},
			{ $set: { "links.$.href": href } }
		);
		return modifiedCount;
	});
};
