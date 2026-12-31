// Test data of the Loadout's effects and poses (#1888, #1968) for the Web
// shots workflow. "wardrobe-looks", with "refetch" first on /loadout/website: a
// made-up player who owns one of each, wears the effect and the moving pose,
// and can buy and wear any other. "wardrobe-old" owns three poses that are not
// sold any more besides, and wears the avatar of them. "worn-effect", "worn-taunt" and "worn-stance" put one on every
// figure of a page (/leaderboards, a profile); "worn-each" gives the players
// of a podium one of each. Nothing of it reaches titan.tf.

import { signedInPage } from "./web-shots-signed-in.mjs";

const WORN = {
	stance: "stance-winner",
	taunt: "taunt-1118",
	unusual: "unusual-33",
};
/** One of each stored kind that is not sold any more
 * (packages/contracts/src/pose-lookalikes.ts). */
const OLD = {
	avatar: "avatar-headfirst",
	stance: "stance-taunt-1107",
	taunt: "taunt-house-style",
};
/** On the figures of a page: the three the shots of the picker buy. */
const BOUGHT = {
	stance: "stance-stand_primary",
	taunt: "taunt-1115",
	unusual: "unusual-99",
};
/** One of these is worn at a time (packages/contracts/src/poses.ts). */
const POSES = ["stance", "taunt", "avatar"];
const ICONS = "https://media.titan.tf/tf2/icons/backpack/player/items";

/** The three looks the player starts with, as the full list has them. */
const FIRST = [
	{
		group: "hat",
		id: WORN.unusual,
		image: "/site-look/unusual-33",
		kind: "unusual",
		name: "Orbiting Fire",
	},
	{
		id: WORN.taunt,
		image: `${ICONS}/all_class/taunt_conga.webp`,
		kind: "taunt",
		name: "Conga",
	},
	{
		id: WORN.stance,
		image: "/site-look/stance-winner",
		kind: "stance",
		name: "Winner Pose",
	},
];

/** Nobody's: the avatar needs one to follow what is worn. */
const STEAM_ID = "0";

/** What the player last wore in game: a Soldier in The Team Captain and the
 * Fancy Dress Uniform (TF2's item numbers). */
const LOOK = {
	class: "soldier",
	items: [378, 446].map((def) => ({
		def,
		effect: null,
		model: null,
		paint: null,
		quality: null,
		style: null,
	})),
	seenAt: "2026-12-20T00:00:00.000Z",
	team: "blu",
};

/** Credit cents, as in packages/contracts/src/wardrobe-catalog.ts. */
const PRICE = { avatar: 6000, stance: 1800, taunt: 6000, unusual: 36_000 };
const priceOf = ({ kind }) => PRICE[kind];
const dto = (item) => ({
	...item,
	blurb: "Test data.",
	clip: null,
	priceCents: priceOf(item),
});

const MINE = {
	badgeYear: null,
	credits: 0,
	equipped: {},
	items: [],
	owned: [],
	progress: {
		battlepassLevel: 0,
		contracts: 0,
		playtimeHours: 0,
		stats: {
			assists: 0,
			deaths: 0,
			kills: 0,
			level: 1,
			questsCompleted: 0,
			roundsWon: 0,
		},
	},
};

export const profileOf = ({ user }) => ({
	activityStreak: 0,
	avatar: "",
	createdAt: null,
	daily: {},
	id: "test-profile",
	legacyId: null,
	name: user.name,
	nameColor: "",
	plusUntil: null,
	score: 0,
	steamId: STEAM_ID,
	username: null,
});

const UNLOCK = /^\/api\/wardrobe\/([^/]+)\/unlock$/;
const EQUIP = /^\/api\/wardrobe\/equip$/;

/** The set for one signed-in test player. */
export const wardrobeLooks =
	(viewer, { old = false, all = old } = {}) =>
	() => {
		let { credits } = viewer.balances;
		let equipped = old
			? { avatar: OLD.avatar, unusual: WORN.unusual }
			: { taunt: WORN.taunt, unusual: WORN.unusual };
		let catalog = FIRST;
		const owned = new Set([
			...Object.values(WORN),
			...(all ? Object.values(OLD) : []),
		]);
		/** The Unusual goes on the avatar with the flair (#1897). */
		const flair = () => (equipped.unusual ? { unusual: equipped.unusual } : {});
		return {
			pages: [signedInPage("/loadout/website", "SiteLook")],
			reads: {
				"/api/core/viewer": () => ({
					...viewer,
					balances: { ...viewer.balances, credits },
					flair: flair(),
					profile: profileOf(viewer),
					user: { ...viewer.user, steamId: STEAM_ID },
				}),
				"/api/flair/mine": () => ({ ...MINE, equipped: flair() }),
				"/api/wardrobe": (live) => ({
					...live,
					equipped,
					items: [
						...live.items,
						...catalog
							.filter(({ id }) => owned.has(id))
							.filter(({ id }) => !live.items.some((item) => item.id === id))
							.map(dto),
					],
					owned: [...owned],
				}),
				"/api/wardrobe/catalog": (live) => {
					catalog = live.items;
					return live;
				},
				[`/api/worn-look/players/${STEAM_ID}`]: () => ({
					hidden: false,
					looks: [LOOK],
					wardrobe: equipped,
				}),
			},
			writes: [
				{
					answer: ([, itemId]) => {
						const priceCents = priceOf(catalog.find(({ id }) => id === itemId));
						owned.add(itemId);
						credits -= priceCents;
						return {
							credits,
							itemId,
							priceCents,
							replayed: false,
							unlockId: `test-unlock-${itemId}`,
						};
					},
					method: "POST",
					path: UNLOCK,
				},
				{
					answer: (_match, { itemId, kind }) => {
						const off = POSES.includes(kind) ? POSES : [kind];
						const rest = Object.fromEntries(
							Object.entries(equipped).filter(([worn]) => !off.includes(worn))
						);
						equipped = itemId ? { ...rest, [kind]: itemId } : rest;
						return { equipped };
					},
					method: "PUT",
					path: EQUIP,
				},
			],
		};
	};

/** How a profile's own HTML starts the looks its figure is drawn from. */
const LOOKS = '\\"hidden\\":false,\\"looks\\":';

/** The set for a visitor: the players of a page wear these kinds in turn. */
const wornLooks =
	(...kinds) =>
	() => {
		const seen = [];
		const nextOf = (player) => {
			if (!seen.includes(player)) {
				seen.push(player);
			}
			const kind = kinds[seen.indexOf(player) % kinds.length];
			return { [kind]: BOUGHT[kind] };
		};
		return {
			pages: [
				(html) => {
					const [kind] = kinds;
					const wardrobe = `\\"wardrobe\\":{\\"${kind}\\":\\"${BOUGHT[kind]}\\"}`;
					return html.replaceAll(LOOKS, `${wardrobe},${LOOKS}`);
				},
			],
			reads: {
				"/api/worn-look/players/*": (live, _query, path) => ({
					...live,
					wardrobe: nextOf(path),
				}),
			},
			writes: [],
		};
	};

/** The sets of this file, by name. */
export const wardrobeSets = (viewer) => ({
	"wardrobe-looks": wardrobeLooks(viewer),
	"wardrobe-old": wardrobeLooks(viewer, { old: true }),
	"worn-each": wornLooks("unusual", "taunt", "stance"),
	"worn-effect": wornLooks("unusual"),
	"worn-stance": wornLooks("stance"),
	"worn-taunt": wornLooks("taunt"),
});
