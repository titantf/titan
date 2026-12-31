// The campaigns that came over from the old site had no picture of their own
// (#2397): each showed its group's, so six Orange campaigns looked the same,
// and some groups took theirs from other websites, where it can disappear.
//
// - A campaign without a picture gets its own (art/challenges, see its
//   CREDITS.md).
// - A group that still has its old picture from another website, or an old one
//   that shows nothing, gets one of ours.
// - So do the old events whose picture is gone from the other website (#5161).
//
// What staff choose stays: only an empty picture, or the exact old one of a
// group or an event, changes.
import {
	ChallengeCategoryModel,
	ChallengeSetModel,
	EventModel,
} from "@hype/db";

/** Campaign id to picture, below `/art/challenges/`, without `.webp`. */
export const CAMPAIGN_PICTURES: Readonly<Record<string, string>> = {
	"6b17c423c0fdef37b635a6cb": "tour/destruction",
	"6b17c423c0fdef37b635a6d3": "tour/act-1",
	"6b17c423c0fdef37b635a6d6": "tour/act-2",
	"6b17c423c0fdef37b635a6d9": "tour/act-3",
	"6b17c423c0fdef37b635a6db": "tour/act-4",
	"6b17c423c0fdef37b635a6de": "world-tour/part-1",
	"6b17c423c0fdef37b635a6e1": "world-tour/part-2",
	"6b17c423c0fdef37b635a6e4": "world-tour/part-3",
	"6b17c423c0fdef37b635a6e7": "world-tour/part-4",
	"6b17c423c0fdef37b635a6ea": "world-tour/part-5",
	"6b17c423c0fdef37b635a6eb": "world-tour/part-6",
	"6b17c423c0fdef37b635a6ee": "world-tour/part-7",
	"6b17c423c0fdef37b635a6f1": "world-tour/part-8",
	"6b17c423c0fdef37b635a6f4": "world-tour/part-9",
	"6b17c423c0fdef37b635a6f7": "world-tour/part-10",
	"6b17c423c0fdef37b635a6fa": "world-tour/part-11",
	"6b17c423c0fdef37b635a6fd": "world-tour/part-12",
	"6b17c423c0fdef37b635a700": "world-tour/finale",
	"6b17c423c0fdef37b635a702": "world-tour/titania",
	"6b17c423c0fdef37b635a705": "events/death-a-thon",
	"6b17c423c0fdef37b635a716": "events/class-war",
	"6b17c423c0fdef37b635a71a": "mysteries/chronos",
	"6b17c423c0fdef37b635a71e": "winter/christmas-wonderland",
	"6b17c423c0fdef37b635a721": "weekly/week-1",
	"6b17c423c0fdef37b635a725": "orange/plaza",
	"6b17c423c0fdef37b635a728": "orange/50-floors",
	"6b17c423c0fdef37b635a72b": "weekly/week-2",
	"6b17c423c0fdef37b635a72e": "machine-attacks/episode-1",
	"6b17c423c0fdef37b635a73d": "orange/underground-base",
	"6b17c423c0fdef37b635a73f": "orange/tower",
	"6b17c423c0fdef37b635a742": "hightower/highway",
	"6b17c423c0fdef37b635a744": "weekly/week-3",
	"6b17c423c0fdef37b635a747": "maps/shoreleave",
	"6b17c423c0fdef37b635a74a": "weekly/week-4",
	"6b17c423c0fdef37b635a750": "maps/intersection",
	"6b17c423c0fdef37b635a758": "titan/death-seeker",
	"6b17c423c0fdef37b635a75b": "titan/machine-manifest",
	"6b17c423c0fdef37b635a75e": "24-hour/week-1",
	"6b17c423c0fdef37b635a777": "weekly/week-5",
	"6b17c423c0fdef37b635a77d": "orange/transport",
	"6b17c423c0fdef37b635a780": "orange/x7",
	"6b17c423c0fdef37b635a783": "hightower/hightower",
	"6b17c423c0fdef37b635a786": "hightower/highertower",
	"6b17c423c0fdef37b635a788": "hightower/2x-highertower",
	"6b17c423c0fdef37b635a7a5": "weekly/week-6",
	"6b17c423c0fdef37b635a7a7": "weekly/week-7",
	"6b17c423c0fdef37b635a7a9": "weekly/week-8",
	"6b17c423c0fdef37b635a7ad": "weekly/week-9",
	"6b17c423c0fdef37b635a7d9": "weekly/week-10",
	"6b17c423c0fdef37b635a7eb": "2021/goodbye-2020",
	"6b1d2b88e0e80b8bbce1dd97": "winter/smissmas-2026",
	"6b27a0eb0dd263e65765a5c2": "events/gathering-2026",
	"6b28d7d09be280438e59aecd": "slender/lights-out",
	"6b2b798c31758617fbace78c": "events/paint-the-chat",
};

/** The start of an old address, and the picture from now on. */
type Swaps = Readonly<Record<string, { old: string; picture: string }>>;

/** By group id. */
export const GROUP_PICTURES: Swaps = {
	"6b17c125c0fdef37b62ba853": {
		old: "https://i.redd.it/l601yryxrjl21.png",
		picture: "/art/challenges/titan/machine-manifest.webp",
	},
	"6b17c125c0fdef37b62ba85d": {
		old: "https://titan.tf/assets/images/backgrounds/expiration_date_06.jpg",
		picture: "/art/challenges/events/events.webp",
	},
	"6b17c125c0fdef37b62ba860": {
		old: "https://steamcdn-a.akamaihd.net/",
		picture: "/art/challenges/winter/christmas-wonderland.webp",
	},
	"6b17c125c0fdef37b62ba861": {
		old: "https://steamuserimages-a.akamaihd.net/",
		picture: "/art/challenges/maps/shoreleave.webp",
	},
	"6b17c125c0fdef37b62ba863": {
		old: "https://steamuserimages-a.akamaihd.net/",
		picture: "/art/challenges/maps/intersection.webp",
	},
	"6b17c125c0fdef37b62ba868": {
		old: "https://images-wixmp-",
		picture: "/servers/covers/machineattacks.webp",
	},
	"6b17c125c0fdef37b62ba872": {
		old: "https://images-wixmp-",
		picture: "/art/challenges/slender/lights-out.webp",
	},
	"6b17c125c0fdef37b62ba875": {
		old: "https://titan.tf/assets/images/backgrounds/jungle_inferno_02.png",
		picture: "/art/challenges/mysteries/chronos.webp",
	},
	"6b17c125c0fdef37b62ba879": {
		old: "https://steamcdn-a.akamaihd.net/",
		picture: "/art/challenges/24-hour/week-1.webp",
	},
	"6b17c125c0fdef37b62ba87d": {
		old: "https://images.unsplash.com/",
		picture: "/art/challenges/2021/goodbye-2020.webp",
	},
};

/** By event id. */
export const EVENT_PICTURES: Swaps = {
	// Slender Fortress Content Update, 21 February 2021
	"6b17f60fc0fdef37b6a6ffdd": {
		old: "https://images-wixmp-",
		picture: "/art/challenges/slender/lights-out.webp",
	},
	// Slender Fortress Saturday Nights, 27 February 2021
	"6b17f60fc0fdef37b6a6fff7": {
		old: "https://steamuserimages-a.akamaihd.net/",
		picture: "/servers/covers/slender.webp",
	},
};

export const pictureAt = (name: string) => `/art/challenges/${name}.webp`;

export interface CampaignPicturesResult {
	campaigns: string[];
	events: string[];
	groups: string[];
}

async function fillCampaigns(): Promise<string[]> {
	const empty = { $in: [null, ""] };
	const rows = await ChallengeSetModel.find(
		{ _id: { $in: Object.keys(CAMPAIGN_PICTURES) }, image: empty },
		{ _id: 1 }
	).lean();
	const done = await Promise.all(
		rows.map(async ({ _id }) => {
			const name = CAMPAIGN_PICTURES[String(_id)];
			if (!name) {
				return null;
			}
			const { modifiedCount } = await ChallengeSetModel.updateOne(
				{ _id, image: empty },
				{ $set: { image: pictureAt(name) } }
			);
			return modifiedCount > 0 ? name : null;
		})
	);
	return done.filter((name) => name !== null);
}

async function swapGroups(): Promise<string[]> {
	const rows = await ChallengeCategoryModel.find(
		{ _id: { $in: Object.keys(GROUP_PICTURES) } },
		{ _id: 1, banner: 1 }
	).lean();
	const done = await Promise.all(
		rows.map(async ({ _id, banner }) => {
			const group = GROUP_PICTURES[String(_id)];
			if (!(group && banner?.startsWith(group.old))) {
				return null;
			}
			const { modifiedCount } = await ChallengeCategoryModel.updateOne(
				{ _id, banner },
				{ $set: { banner: group.picture } }
			);
			return modifiedCount > 0 ? group.picture : null;
		})
	);
	return done.filter((picture) => picture !== null);
}

async function swapEvents(): Promise<string[]> {
	const rows = await EventModel.find(
		{ _id: { $in: Object.keys(EVENT_PICTURES) } },
		{ _id: 1, banner: 1 }
	).lean();
	const done = await Promise.all(
		rows.map(async ({ _id, banner }) => {
			const event = EVENT_PICTURES[String(_id)];
			if (!(event && banner?.startsWith(event.old))) {
				return null;
			}
			const { modifiedCount } = await EventModel.updateOne(
				{ _id, banner },
				{ $set: { banner: event.picture } }
			);
			return modifiedCount > 0 ? event.picture : null;
		})
	);
	return done.filter((picture) => picture !== null);
}

/** A no-op once every campaign, group and event has a picture of ours. */
export async function ensureCampaignPictures(): Promise<CampaignPicturesResult> {
	const [campaigns, events, groups] = await Promise.all([
		fillCampaigns(),
		swapEvents(),
		swapGroups(),
	]);
	return { campaigns, events, groups };
}
