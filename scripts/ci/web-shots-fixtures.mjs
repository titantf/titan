// Test data for the Web shots workflow (`SHOT_FIXTURES`, web-shots.mjs). The
// page is the live site's; only the answers below are replaced, and only
// inside the CI browser. The player is made up: no real name, account id,
// session or inventory. Each set is a function, so every size and theme
// starts fresh. `reads` answers a GET path, given titan.tf's own signed-out
// answer and the query (URLSearchParams); `writes` answers a write, given the path match and the body sent.
// Any other write is blocked by the script.

import { safeTry, wallet } from "./web-shots-balances.mjs";
import { equip } from "./web-shots-equip.mjs";
import { santaHat } from "./web-shots-santa-hat.mjs";
import { wornAvatar } from "./web-shots-worn-avatar.mjs";

const TF2_ICONS = "/assets/tf/icons/backpack";

/** Items by look: two TF2 models in non-gold qualities, one titan card. */
const ITEMS = {
	card: {
		image: "/art/items/golden-key.webp",
		name: "Golden Key",
		quality: "Rare",
	},
	strange: {
		image: `${TF2_ICONS}/weapons/c_models/c_pickaxe/c_pickaxe.webp`,
		name: "The Escape Plan",
		quality: "Strange",
	},
	unusual: {
		image: `${TF2_ICONS}/player/items/soldier/soldier_pot.webp`,
		name: "Stainless Pot",
		quality: "Unusual",
	},
};

const adventItem = (look) => ({
	...ITEMS[look],
	chest: false,
	description: "",
	itemId: `test-item-${look}`,
	kind: "item",
	quantity: 1,
});

const PAST_DOOR = [{ amount: 50_000, kind: "credits" }];
const OPEN_DOOR = /^\/api\/advent\/doors\/(\d+)\/open$/;

/** The live calendar with a test player who opened every door before today's. */
function advent(reward, startsOpen = false) {
	return () => {
		let open = startsOpen;
		let shown = null;
		const read = (live) => {
			const { calendar } = live;
			if (!calendar) {
				return live;
			}
			const today = calendar.today ?? calendar.doors.length;
			const doors = calendar.doors.map((door) => {
				const past = door.day < today;
				if (door.day > today) {
					return door;
				}
				return {
					...door,
					openedAt: past || open ? `${door.date}T12:00:00.000Z` : null,
					reward: past ? PAST_DOOR : (open && reward) || null,
					state: past || open ? "opened" : "ready",
				};
			});
			shown = {
				calendar: { ...calendar, doors },
				viewer: {
					banned: false,
					fullRewards: true,
					keepsake: null,
					opened: open ? today : today - 1,
					playedTodaySeconds: 2400,
					snowAllowance: 0,
					streak: { from: 1, intact: true },
					totalPlaySeconds: 360_000,
				},
			};
			return shown;
		};
		return {
			reads: { "/api/advent": read },
			writes: [
				{
					answer: ([, day]) => {
						open = true;
						return {
							alreadyOpened: false,
							day: Number(day),
							keepsake: null,
							paid: reward,
							reduced: false,
							state: read(shown ?? { calendar: null, viewer: null }),
						};
					},
					method: "POST",
					path: OPEN_DOOR,
				},
			],
		};
	};
}

const santaItem = (look) => ({
	...ITEMS[look],
	id: `test-copy-${look}`,
	itemId: `test-item-${look}`,
	type: look === "card" ? "Consumable" : "Cosmetic",
	valueCents: 5000,
});

const OPEN_PARCEL = /^\/api\/secret-santa\/parcel\/open$/;

/** The live event moved to opening day, with a gift for the test player. */
function santa(looks, startsOpen = false) {
	return () => {
		let open = startsOpen;
		let event = null;
		const state = () => {
			const at = Date.parse(event.schedule.opensAt);
			const day = (hours) => new Date(at + hours * 3_600_000).toISOString();
			return {
				event: { ...event, stage: "open" },
				now: day(12),
				viewer: {
					entry: { matchedAt: day(-24), state: "matched" },
					incoming: {
						autoDelivered: false,
						canOpen: !open,
						card: open ? "Merry Christmas! See you on the server." : null,
						id: "test-parcel-in",
						items: open ? looks.map(santaItem) : null,
						openedAt: open ? day(12) : null,
						paper: "candy",
						santa: open
							? { avatar: "", name: "Test Santa", profileHref: null }
							: null,
						state: open ? "opened" : "wrapped",
					},
					outgoing: {
						canChange: false,
						canUnwrap: false,
						card: "Have a good one.",
						id: "test-parcel-out",
						items: [santaItem("card")],
						openedAt: null,
						paper: "pine",
						returnedReason: null,
						state: "wrapped",
						wrappedAt: day(-48),
					},
					recipient: {
						avatar: "",
						name: "Test Player",
						profileHref: null,
					},
					staff: false,
				},
			};
		};
		return {
			reads: {
				"/api/secret-santa/state": (live) => {
					({ event } = live);
					return event ? state() : live;
				},
			},
			writes: [
				{
					answer: () => {
						open = true;
						return state();
					},
					method: "POST",
					path: OPEN_PARCEL,
				},
			],
		};
	};
}

/** A signed-in player who does not exist, 18 or older, with credits to spend. */
const TEST_VIEWER = {
	age: {
		adultConfirmedAt: "2026-01-01T00:00:00.000Z",
		bracket: "18plus",
		confirmedAt: "2026-01-01T00:00:00.000Z",
	},
	balances: { credits: 5_000_000, gems: 0, luckycoins: 0, tokens: 0 },
	ban: null,
	level: 1,
	levelProgress: 0,
	playing: null,
	plus: false,
	profile: null,
	seenBadges: [],
	timezone: null,
	unreadNotifications: 0,
	unviewedNotifications: 0,
	user: {
		id: "test-viewer",
		image: null,
		name: "TEST DATA",
		role: "user",
		steamId: null,
	},
};

/** The shop item the test player buys: a live one, named by its live id. */
const BOUGHT = {
	id: "6b26a0a0241e21f7de36799d",
	level: 87,
	name: "Dud Nuke",
	price: 9999,
	quality: "Epic",
};

const SHOP_BUY = /^\/api\/commerce\/shop\/buy$/;

/** Buying in the shop (/shop?category=Consumable&search=Dud+Nuke, "refetch" first). */
const shopBuy = () => ({
	reads: { "/api/core/viewer": () => TEST_VIEWER },
	writes: [
		{
			answer: () => ({
				currency: "credits",
				items: [BOUGHT],
				purchaseId: "test-purchase",
				recipient: null,
				replayed: false,
				total: BOUGHT.price,
			}),
			method: "POST",
			path: SHOP_BUY,
		},
	],
});

const MARKET_BUY = /^\/api\/market\/listings\/([0-9a-f]{24})\/buy$/;

/**
 * Buying on the market (/market/6b17c160c0fdef37b62cf968, "refetch" first):
 * the live listings of one item, sold by a made-up player.
 */
function marketBuy() {
	let listings = [];
	let sold = null;
	return {
		reads: {
			"/api/core/viewer": () => TEST_VIEWER,
			"/api/market/listings/item/6b17c160c0fdef37b62cf968": (live) => {
				listings = live.listings.map((listing) => ({
					...listing,
					seller: {
						...listing.seller,
						avatar: "",
						flair: null,
						name: "Test Seller",
						nameColor: "",
						steamId: "0",
						userId: "test-seller",
					},
				}));
				return {
					...live,
					listings: listings.filter((listing) => listing.id !== sold),
				};
			},
		},
		writes: [
			{
				answer: ([, id]) => {
					const { item, price } = listings.find((listing) => listing.id === id);
					sold = id;
					return { item, label: item.name, level: 64, price };
				},
				method: "POST",
				path: MARKET_BUY,
			},
		],
	};
}

const chestItem = (name, quality, art) => ({
	description: "",
	function: "",
	image: `art/items/${art}.webp`,
	itemId: `test-item-${art}`,
	legacyId: null,
	levelRange: { max: 100, min: 1 },
	limited: false,
	name,
	price: 0,
	quality,
	sale: 0,
	type: "Consumable",
});

/** What the test chests give, best first. */
const CHEST_PULLS = [
	chestItem("Dud Nuke", "Epic", "dud-nuke"),
	chestItem("Encore Ticket", "Rare", "encore-ticket"),
	chestItem("Gift Wrap", "Uncommon", "gift-wrap"),
	chestItem("Deflator", "Rare", "deflator"),
	chestItem("Chat Megaphone", "Uncommon", "chat-megaphone"),
	chestItem("Giant Yourself", "Epic", "giant-yourself"),
];
const TEST_CHEST = {
	...chestItem("Test Chest", "Rare", "golden-key"),
	function: "Chest",
	image: "https://titan.tf/arcade/fortune/crate.webp",
	itemId: "test-chest",
	levelRange: null,
	type: "Chest",
};

const OPEN_CHESTS = /^\/api\/inventory\/chests\/open$/;

/** Opening chests (/inventory/me?category=Chest): six of one kind. */
function chestOpen() {
	let left = CHEST_PULLS.map((_, index) => `test-chest-${index}`);
	return {
		reads: {
			"/api/inventory/chests": () => ({
				items: left.map((id) => ({
					...TEST_CHEST,
					count: 1,
					favourite: false,
					id,
				})),
				kinds: left.length > 0 ? [{ ...TEST_CHEST, count: left.length }] : [],
				limit: 120,
				page: 1,
				pages: 1,
				total: left.length,
			}),
			"/api/inventory/chests/test-chest-0/reel": () => ({
				items: Array.from({ length: 8 }, () => CHEST_PULLS).flat(),
				upgradeChancePct: 3,
			}),
		},
		writes: [
			{
				answer: (_match, body) => {
					const opened = body.ids ?? left.slice(0, body.count);
					left = left.filter((id) => !opened.includes(id));
					return {
						errors: [],
						play: null,
						results: opened.map((chestId, index) => ({
							chemistrySet: null,
							chestId,
							goldenKey: null,
							inventoryId: `test-copy-${chestId}`,
							item: CHEST_PULLS[index % CHEST_PULLS.length],
							level: 87 - index * 9,
							upgraded: index === 0,
						})),
					};
				},
				method: "POST",
				path: OPEN_CHESTS,
			},
		],
	};
}

/** The test player's own backpack: single copies, each with a history page. */
const OWNED = CHEST_PULLS.map((item, index) => ({
	...item,
	count: 1,
	favourite: false,
	id: `test-owned-${index}`,
	level: 87 - index * 9,
	serial: index + 1,
}));
const OWNER = {
	avatar: "",
	isOwner: true,
	maxSlots: 1000,
	name: "TEST DATA",
	privateInventory: false,
	steamId: "0",
};

/** How many of `items` share each value of `key`. */
const countBy = (items, key) => {
	const counts = new Map();
	for (const item of items) {
		counts.set(item[key], (counts.get(item[key]) ?? 0) + 1);
	}
	return [...counts].map(([value, count]) => ({ count, value }));
};

/** Your own items (/inventory/me): the search works, each opens with every action. */
const inventory = () => ({
	reads: {
		"/api/inventory/users/me/items": (_live, query) => {
			const search = (query.get("search") ?? "").toLowerCase();
			const found = OWNED.filter(({ name }) =>
				name.toLowerCase().includes(search)
			);
			const category = query.get("category") ?? "Any";
			const items = found.filter(
				({ type }) => category === "Any" || type === category
			);
			return {
				facets: {
					locked: 0,
					qualities: countBy(items, "quality"),
					tradable: items.length,
					types: countBy(found, "type"),
				},
				items,
				limit: 120,
				mode: "inspect",
				owner: OWNER,
				page: 1,
				pages: 1,
				summary: { held: 0, total: OWNED.length },
				total: items.length,
			};
		},
		...Object.fromEntries(
			OWNED.map((item) => [
				`/api/inventory/items/${item.id}`,
				() => ({
					actions: {
						equipSlots: [],
						preview: true,
						primary: "use",
						sellable: true,
						sellPrice: 5000,
					},
					item,
					owner: OWNER,
					serial: item.serial,
				}),
			])
		),
	},
	writes: [],
});

export const FIXTURES = {
	"advent-card": advent([adventItem("card")]),
	"advent-opened": advent([adventItem("unusual")], true),
	"advent-strange": advent([adventItem("strange")]),
	"advent-token": advent([{ amount: 25, kind: "gems" }]),
	"advent-unusual": advent([adventItem("unusual")]),
	"chest-open": chestOpen,
	equip: equip(TEST_VIEWER),
	inventory,
	"market-buy": marketBuy,
	"safe-try": safeTry(TEST_VIEWER),
	santa: santa(["unusual", "strange", "card"]),
	"santa-hat": santaHat(TEST_VIEWER),
	"santa-opened": santa(["unusual", "strange", "card"], true),
	"shop-buy": shopBuy,
	wallet: wallet(TEST_VIEWER),
	"worn-avatar": wornAvatar(TEST_VIEWER),
};

/** The named sets ("advent-token santa") as one; an unknown name throws. */
export function fixturesFor(names) {
	const sets = names.map((name) => {
		if (!Object.hasOwn(FIXTURES, name)) {
			throw new Error(
				`no test data "${name}" (${Object.keys(FIXTURES).join(", ")})`
			);
		}
		return FIXTURES[name]();
	});
	return {
		reads: Object.assign({}, ...sets.map((set) => set.reads)),
		writes: sets.flatMap((set) => set.writes),
	};
}
