// Test data for the Web shots workflow (`SHOT_FIXTURES`, web-shots.mjs). The page is the live site's; only the
// answers below are replaced, and only inside the CI browser. The player is made up: no real name, account id, session or inventory. Each set is a function, so every shot starts fresh. `reads` answers a GET path, given titan.tf's own signed-out
// answer and the query (URLSearchParams); `writes` answers a write, given the path match and the body sent.
// A path that ends in "/*" stands for all under it, and `pages` changes the page's own HTML. Any other write is blocked.

import { age } from "./web-shots-age.mjs";
import { avatarCrowd } from "./web-shots-avatar-crowd.mjs";
import { backAnswers } from "./web-shots-back.mjs";
import { safeTry, tickets, wallet } from "./web-shots-balances.mjs";
import { bank } from "./web-shots-bank.mjs";
import { weaponKits } from "./web-shots-blueprints.mjs";
import { brokenWeapons } from "./web-shots-broken.mjs";
import { bulkSets } from "./web-shots-bulk-jobs.mjs";
import { chat } from "./web-shots-chat.mjs";
import { chemistry } from "./web-shots-chemistry.mjs";
import { CHEST_PULLS, chestOpen } from "./web-shots-chest.mjs";
import { climbHat } from "./web-shots-climb.mjs";
import { coinflipSettles } from "./web-shots-coinflip.mjs";
import { consumables } from "./web-shots-consumables.mjs";
import { contractSets } from "./web-shots-contracts.mjs";
import { equipSets } from "./web-shots-equip.mjs";
import { eventHost } from "./web-shots-event-host.mjs";
import { petTripSets } from "./web-shots-expeditions.mjs";
import { farmDefence } from "./web-shots-farm-defence.mjs";
import { gameSettings, plusSettings } from "./web-shots-game-settings.mjs";
import { unusualGravestone } from "./web-shots-gravestone.mjs";
import { guildLevel } from "./web-shots-guild-level.mjs";
import { EGG_KINDS, hatching } from "./web-shots-hatch.mjs";
import { inspect } from "./web-shots-inspect.mjs";
import { CARD_ITEM, contractItem } from "./web-shots-item-card.mjs";
import { foundGrid, foundSteps } from "./web-shots-items-found.mjs";
import { liveCounts } from "./web-shots-live-counts.mjs";
import { loadoutSets } from "./web-shots-loadout.mjs";
import { lookDesigner } from "./web-shots-look-pieces.mjs";
import { marketBuy } from "./web-shots-market-buy.mjs";
import { markSets } from "./web-shots-marks.mjs";
import { miniHats } from "./web-shots-mini-hats.mjs";
import { nameMarks } from "./web-shots-names.mjs";
import { notifications } from "./web-shots-notifications.mjs";
import { oneCopy } from "./web-shots-one-copy.mjs";
import { onePress } from "./web-shots-one-press.mjs";
import { outpostOwn } from "./web-shots-outpost.mjs";
import { youOwn } from "./web-shots-owned.mjs";
import { paint } from "./web-shots-paint.mjs";
import { dexSets } from "./web-shots-petdex.mjs";
import { pets } from "./web-shots-pets.mjs";
import { postEdit } from "./web-shots-post-edit.mjs";
import { presets, withPresets } from "./web-shots-presets.mjs";
import { queueSets } from "./web-shots-queue.mjs";
import { quick } from "./web-shots-quick.mjs";
import { rebirth } from "./web-shots-rebirth.mjs";
import { roleMarks } from "./web-shots-role-marks.mjs";
import { roundMusic } from "./web-shots-round-music.mjs";
import { santaHat } from "./web-shots-santa-hat.mjs";
import { shiny } from "./web-shots-shiny.mjs";
import { PARTY_HAT, shopBuy } from "./web-shots-shop.mjs";
import { siteThemesMine } from "./web-shots-site-theme-mine.mjs";
import { sleigh } from "./web-shots-sleigh.mjs";
import { stocking } from "./web-shots-stocking.mjs";
import { styles } from "./web-shots-styles.mjs";
import { MIXED_LOOK, theme } from "./web-shots-theme.mjs";
import { designer } from "./web-shots-theme-designer.mjs";
import { themeSeen } from "./web-shots-theme-seen.mjs";
import { ticketSets } from "./web-shots-tickets.mjs";
import { tournament } from "./web-shots-tournament.mjs";
import { unusualTypes } from "./web-shots-unusual.mjs";
import { unusualPairs } from "./web-shots-unusual-pairs.mjs";
import { upgrades } from "./web-shots-upgrades.mjs";
import { wardrobeLooks, wornLooks } from "./web-shots-wardrobe.mjs";
import { workshopAdmin } from "./web-shots-workshop.mjs";
import { wornAvatar, wornUnusuals } from "./web-shots-worn-avatar.mjs";
import { wornPose } from "./web-shots-worn-pose.mjs";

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
	tag: CARD_ITEM,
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
					latePlaySeconds: 600,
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
	itemId: `test-item-${look}`,
	...ITEMS[look],
	id: `test-copy-${look}`,
	type: ITEMS[look].type ?? (look === "card" ? "Consumable" : "Cosmetic"),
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
const inventory = (owned = OWNED) => ({
	reads: {
		"/api/inventory/users/me/items": (_live, query) => {
			const search = (query.get("search") ?? "").toLowerCase();
			const found = owned.filter(({ name }) =>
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
				summary: { held: 0, total: owned.length },
				total: items.length,
			};
		},
		...Object.fromEntries(
			owned.map((item) => [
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

/** A test player at place 12 on every legend, for the Legends page (#1779). */
const legendsPlace = () => ({
	reads: {
		"/api/core/viewer": () => TEST_VIEWER,
		"/api/legends/me": () => ({
			isLegend: false,
			legends: [1, 2, 3, 4, 5, 6, 7].map((slot) => ({
				bannerEarned: false,
				damage: 45_000,
				finalBlow: false,
				rank: 12,
				slot,
			})),
			slayer: false,
		}),
	},
	writes: [],
});

export const FIXTURES = {
	"advent-card": advent([adventItem("card")]),
	"advent-opened": advent([adventItem("unusual")], true),
	"advent-strange": advent([adventItem("strange")]),
	"advent-token": advent([{ amount: 25, kind: "gems" }]),
	"advent-unusual": advent([adventItem("unusual")]),
	"age-none": age(TEST_VIEWER, "16plus"),
	"age-under18": age(TEST_VIEWER, "under18"),
	"avatar-crowd": avatarCrowd(TEST_VIEWER),
	"back-answers": backAnswers(TEST_VIEWER),
	bank: bank(TEST_VIEWER),
	"bank-auto": bank(TEST_VIEWER, { auto: true }),
	"bank-no-bot": bank(TEST_VIEWER, { mode: "paused" }),
	"bank-trade": bank(TEST_VIEWER, { trade: true }),
	...petTripSets(TEST_VIEWER, inventory),
	broken: brokenWeapons(TEST_VIEWER, inventory),
	...bulkSets(TEST_VIEWER),
	"bank-paused": bank(TEST_VIEWER, { mode: "orders-paused" }),
	chat: chat(TEST_VIEWER),
	chemistry: chemistry(TEST_VIEWER),
	"chest-open": chestOpen,
	"climb-hat": climbHat,
	"coinflip-settles": coinflipSettles,
	consumables: consumables(TEST_VIEWER),
	"contract-item": contractItem,
	...contractSets(TEST_VIEWER),
	...equipSets(TEST_VIEWER),
	"event-host": eventHost,
	"farm-defence": farmDefence(TEST_VIEWER),
	"game-settings": gameSettings(TEST_VIEWER),
	inspect: inspect(TEST_VIEWER, inventory),
	inventory: () => inventory(),
	"guild-level": guildLevel,
	"hatch-kinds": hatching(TEST_VIEWER, inventory, 1, EGG_KINDS),
	"hatch-many": hatching(TEST_VIEWER, inventory, 24),
	"hatch-one": hatching(TEST_VIEWER, inventory),
	"items-found": foundSteps(TEST_VIEWER),
	"items-found-grid": foundGrid(TEST_VIEWER),
	"legends-place": legendsPlace,
	"live-counts": liveCounts,
	...loadoutSets(TEST_VIEWER),
	"look-designer": lookDesigner(TEST_VIEWER),
	"look-designer-ended": lookDesigner(TEST_VIEWER, { plus: false }),
	"look-designer-five": lookDesigner(TEST_VIEWER, { count: 5 }),
	"market-buy": marketBuy(TEST_VIEWER),
	...markSets(TEST_VIEWER),
	"mini-hats": miniHats(TEST_VIEWER, inventory, chestOpen),
	names: nameMarks(TEST_VIEWER),
	notifications: notifications(TEST_VIEWER),
	"one-copy": oneCopy(TEST_VIEWER, inventory, chestOpen),
	"one-press": onePress(TEST_VIEWER, inventory, chestOpen),
	"outpost-own": outpostOwn(TEST_VIEWER),
	"outpost-own-paused": outpostOwn(TEST_VIEWER, { plus: false }),
	owned: youOwn(TEST_VIEWER),
	paint: paint(TEST_VIEWER, inventory),
	...dexSets(TEST_VIEWER),
	pets: pets(TEST_VIEWER, inventory),
	"plus-settings": plusSettings(TEST_VIEWER),
	"post-edit": postEdit(TEST_VIEWER),
	presets: presets(TEST_VIEWER),
	...queueSets(TEST_VIEWER),
	quick: quick(TEST_VIEWER, inventory),
	"quick-full": quick(TEST_VIEWER, inventory, { full: true }),
	"quick-none": quick(TEST_VIEWER, inventory, { full: true, waits: false }),
	rebirth: rebirth(TEST_VIEWER),
	"role-marks": roleMarks(TEST_VIEWER),
	"round-music": roundMusic(TEST_VIEWER, inventory),
	"safe-try": safeTry(TEST_VIEWER),
	santa: santa(["unusual", "strange", "card"]),
	"santa-hat": santaHat(TEST_VIEWER),
	"santa-opened": santa(["unusual", "strange", "card"], true),
	"santa-tag": santa(["tag"], true),
	shiny: shiny(TEST_VIEWER, inventory),
	"shop-buy": shopBuy(TEST_VIEWER),
	"shop-buy-look": shopBuy(TEST_VIEWER, PARTY_HAT),
	"site-own": designer(TEST_VIEWER, { inventory, site: 0 }),
	"site-own-mint": designer(TEST_VIEWER, { inventory, site: 1 }),
	"site-themes-mine": siteThemesMine(TEST_VIEWER, inventory),
	sleigh,
	stocking: stocking(TEST_VIEWER, inventory, chestOpen),
	styles: styles(TEST_VIEWER, inventory),
	theme: theme(TEST_VIEWER, inventory),
	"theme-designer": designer(TEST_VIEWER),
	"theme-designer-ended": designer(TEST_VIEWER, { plus: false }),
	"theme-designer-five": designer(TEST_VIEWER, { count: 5 }),
	"theme-mixed": theme(TEST_VIEWER, inventory, MIXED_LOOK),
	"theme-seen": themeSeen(TEST_VIEWER),
	tickets: tickets(TEST_VIEWER),
	...ticketSets,
	"unusual-types": unusualTypes(TEST_VIEWER, inventory),
	tournament: tournament(TEST_VIEWER),
	"unusual-gravestone": unusualGravestone(TEST_VIEWER, inventory),
	"unusual-pairs": unusualPairs(TEST_VIEWER, inventory),
	upgrades: upgrades(TEST_VIEWER, inventory),
	wallet: wallet(TEST_VIEWER),
	"wardrobe-looks": wardrobeLooks(TEST_VIEWER),
	"wardrobe-old": wardrobeLooks(TEST_VIEWER, { old: true }),
	"weapon-kits": weaponKits(TEST_VIEWER, inventory),
	"workshop-admin": workshopAdmin(TEST_VIEWER),
	"worn-avatar": wornAvatar(TEST_VIEWER),
	"worn-each": wornLooks("unusual", "taunt", "stance"),
	"worn-effect": wornLooks("unusual"),
	"worn-pose": wornPose(TEST_VIEWER),
	"worn-pose-crowd": wornPose(TEST_VIEWER, { crowd: "moving" }),
	"worn-pose-steam": wornPose(TEST_VIEWER, { steam: true }),
	"worn-stance": wornLooks("stance"),
	"worn-still-crowd": wornPose(TEST_VIEWER, { crowd: "still" }),
	"worn-taunt": wornLooks("taunt"),
	"worn-unusuals": wornUnusuals(TEST_VIEWER),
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
		keepsPictures: sets.some((set) => set.keepsPictures),
		pages: sets.flatMap((set) => set.pages ?? []),
		reads: withPresets(Object.assign({}, ...sets.map((set) => set.reads))),
		setUps: sets.flatMap((set) => set.setUp ?? []),
		writes: sets.flatMap((set) => set.writes),
	};
}
