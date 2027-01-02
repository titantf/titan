// Test data of the TF2 items on /loadout for the Web shots workflow, the set
// "loadout" of web-shots-fixtures.mjs: a made-up player whose Soldier wears a
// Strange Rocket Launcher with Strange Parts and all there is to pick, and a
// painted hat with spells that the Scout wears too. "refetch" first. Saves are
// answered here and never reach titan.tf. The set "loadout-backbling" puts a
// Backbling (#332) on each preset too: six plain ones, a painted Lantern on the
// seventh and none on the last. The set "loadout-random" has random slots
// (#2285): one with the item it gave last, one of the player's own selection,
// one with nothing selected, and a random hat and taunt. The set
// "loadout-cards" has saved loadouts of the classes in My loadouts and Browse
// (#7054): one with every slot in use and one with few.

const LOADOUTS = "/api/tf2/creations/loadouts";
const PRESETS = [0, 1, 2, 3, 4, 5, 6, 7];

/** The B.M.O.C., a hat every class can have. */
const HAT = {
	defindex: 666,
	paint: 0x7d_40_71,
	quality: "unusual",
	slot: "cosmetic",
	spells: ["spectral-spectrum", "team-spirit-footprints"],
	unusual: 13,
};
const LAUNCHER = {
	defindex: 18,
	killstreak: 3,
	killstreaker: 2002,
	parts: [39, 21],
	quality: "strange",
	sheen: 1,
	slot: "primary",
};

const payload = (cls, items) => ({
	class: cls,
	held: "primary",
	items,
	schemaVersion: 1,
});
const START = [
	payload("soldier", [LAUNCHER, HAT]),
	payload("scout", [{ defindex: 13, slot: "primary" }, HAT]),
];

const own = (slot, items, place) => ({ from: "own", items, place, slot });
const all = (slot, place) => ({ from: "all", items: [], place, slot });
const primary = (defindex) => ({ defindex, slot: "primary" });
const cap = (paint) => ({ defindex: 378, paint, slot: "cosmetic" });
const RANDOM = [
	{
		...payload("soldier", [LAUNCHER, HAT]),
		random: [
			own("primary", [LAUNCHER, primary(127), primary(228), primary(414)]),
			all("secondary"),
			own("melee", []),
			all("cosmetic", 1),
			own("cosmetic", [cap(0x7d_40_71), { ...HAT, paint: 0xe7_b5_3b }], 2),
			all("taunt", 1),
		],
	},
];
/** What the random slots gave at the last spawn. */
const NOW = [
	{ defindex: 228, slot: "primary" },
	{ defindex: 442, slot: "secondary" },
	{ defindex: 378, place: 2, slot: "cosmetic" },
];

/** `function`, name, quality and paint. */
const BACKS = [
	["great_sword", "Great Sword", "Legendary"],
	["gargoyle", "Gargoyle", "Epic"],
	["jack_o_lantern", "Jack-o'-lantern", "Rare"],
	["oil_drum", "Oil Drum", "Uncommon"],
	["wall_clock", "Wall Clock", "Uncommon"],
	["milk_jug", "Milk Jug", "Common"],
	["lantern", "Lantern", "Rare", "66FF99"],
];
const backSlot = ([slug, name, quality, spec]) => ({
	category: "Backbling",
	favourite: false,
	group: "Cosmetics",
	item: {
		description: "",
		function: slug,
		image: `art/items/backbling-${slug.replaceAll("_", "-")}.webp`,
		itemId: `test-item-${slug}`,
		limited: false,
		name: `Backbling: ${name}`,
		paint: spec
			? { at: "2026-12-20T12:00:00.000Z", key: "custom", spec }
			: null,
		price: 0,
		quality,
		sale: 0,
		type: "Backbling",
		typeExplanation: null,
	},
	label: "Backbling",
	poolSize: null,
	random: false,
	rolled: null,
	slot: 97,
});

const PRESET = /^\/api\/tf2\/creations\/loadouts\/active\/presets\/(\d)$/;
const CHANGES = /^\/api\/tf2\/creations\/loadouts\/active\/presets$/;

/** The set for one signed-in test player, with `backs` on the presets, `start`
 * on the first one and `now` in its random slots. */
const loadout =
	(viewer, { backs = [], now, start = START } = {}) =>
	() => {
		const worn = new Map([[0, new Map(start.map((p) => [p.class, p]))]]);
		const wear = (preset, items) => {
			const classes = worn.get(preset) ?? new Map();
			worn.set(preset, classes.set(items.class, items));
		};
		const loadouts = (preset) =>
			[...(worn.get(preset)?.values() ?? [])].map((items, at) => ({
				class: items.class,
				name: "TEST DATA",
				...(items.random && now ? { now } : {}),
				payload: items,
				slug: `testdata${preset}${at}`,
			}));
		const viewOf = (preset) => ({ enabled: true, loadouts: loadouts(preset) });
		return {
			reads: {
				"/api/core/viewer": () => viewer,
				"/api/inventory/loadout": () => ({
					activePreset: 0,
					presets: PRESETS.map((preset) => ({
						preset,
						slots: backs.slice(preset, preset + 1).map(backSlot),
					})),
				}),
				"/api/inventory/loadout/weapons": () => ({ copies: [], presets: [] }),
				[`${LOADOUTS}/active`]: () => ({ active: [], enabled: true }),
				[`${LOADOUTS}/active/counts`]: () => ({
					weapons: [
						{
							defindex: LAUNCHER.defindex,
							kills: 1234,
							parts: [
								{ count: 5678, type: 39 },
								{ count: 12, type: 21 },
							],
						},
					],
				}),
				...Object.fromEntries(
					PRESETS.map((preset) => [
						`${LOADOUTS}/active/presets/${preset}`,
						() => viewOf(preset),
					])
				),
			},
			writes: [
				{
					answer: ([, preset], items) => {
						wear(Number(preset), items);
						return viewOf(Number(preset));
					},
					method: "PUT",
					path: PRESET,
				},
				{
					answer: (_match, { changes }) => {
						for (const change of changes) {
							wear(change.preset, change.payload);
						}
						const changed = new Set(changes.map(({ preset }) => preset));
						return {
							enabled: true,
							presets: [...changed].map((preset) => ({
								loadouts: loadouts(preset),
								preset,
							})),
						};
					},
					method: "PUT",
					path: CHANGES,
				},
			],
		};
	};

const hatsOf = (defindexes) =>
	defindexes.map((defindex) => ({ defindex, slot: "cosmetic" }));
/** Weapons by slot and cosmetics of a class: all slots full, and a few. */
const SAVED = {
	engineer: [
		[
			["primary", 141],
			["secondary", 140],
			["melee", 142],
		],
		[48, 378],
	],
	soldier: [
		[
			["primary", 127],
			["secondary", 226],
			["melee", 128],
		],
		[378, 30_743],
	],
	spy: [
		[
			["secondary", 61],
			["melee", 225],
			["pda2", 59],
		],
		[55, 378],
	],
};
/** Schadenfreude, the Conga, the High Five and the Kazotsky Kick. */
const TAUNTS = [463, 1118, 167, 1157];

/** Two saved loadouts of `cls`, as a list answers them. */
function savedOf(cls, owner) {
	const [weapons, hats] = SAVED[cls] ?? SAVED.soldier;
	const arms = weapons.map(([slot, defindex]) => ({ defindex, slot }));
	const [{ slot: held }] = arms;
	const row = (at, name, list) => ({
		createdAt: "2027-01-02T08:00:00.000Z",
		forkedFrom: null,
		id: `00000000000000000000000${at}`,
		kind: "loadout",
		name,
		owner,
		payload: { ...payload(cls, list), held },
		saveCount: 3 - at,
		slug: `testdata${cls}${at}`,
		updatedAt: "2027-01-02T08:00:00.000Z",
		visibility: "public",
	});
	const taunts = TAUNTS.map((defindex, at) => ({
		defindex,
		place: at + 1,
		slot: "taunt",
	}));
	return [
		row(1, "TEST DATA full", [...arms, HAT, ...hatsOf(hats), ...taunts]),
		row(2, "TEST DATA few", [arms[0], HAT]),
	];
}

const cards = (viewer) => () => {
	const set = loadout(viewer)();
	const owner = { avatar: "", id: "test", name: "TEST DATA", steamId: null };
	const list = (_live, query) => ({
		items: savedOf(query.get("class"), owner),
		nextCursor: null,
	});
	return {
		...set,
		reads: {
			...set.reads,
			[LOADOUTS]: list,
			[`${LOADOUTS}/mine`]: list,
			[`${LOADOUTS}/saved`]: () => ({ items: [], nextCursor: null }),
		},
	};
};

/** The sets by name. */
export const loadoutSets = (viewer) => ({
	loadout: loadout(viewer),
	"loadout-backbling": loadout(viewer, { backs: BACKS }),
	"loadout-cards": cards(viewer),
	"loadout-random": loadout(viewer, { now: NOW, start: RANDOM }),
});
