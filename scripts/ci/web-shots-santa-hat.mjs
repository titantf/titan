// Test data of the Santa Hat 2026 item (#1506) for the Web shots workflow,
// the set "santa-hat" of web-shots-fixtures.mjs: a made-up player owns the
// hat. "refetch" first. /inventory/me shows the item (click it for the
// preview on the player's avatar); /market/6b17c160c0fdef37b62cf968 shows
// one seller who wears the hat beside sellers who do not.

const HAT = "hat-santa-2026";
const HAT_IMAGE = "/site-look/hat-santa-2026";
const MARKET = "/api/market/listings/item/6b17c160c0fdef37b62cf968";

const ITEM = {
	count: 1,
	description: "Avatar hat. Earned with 5 festive contracts.",
	favourite: false,
	function: `Site_Flair:${HAT}`,
	id: "test-santa-hat",
	image: HAT_IMAGE,
	itemId: "test-item-santa-hat",
	legacyId: null,
	level: 87,
	levelRange: null,
	limited: false,
	name: "Santa Hat 2026",
	price: 0,
	quality: "Legendary",
	sale: 0,
	serial: 1,
	type: "Site Look",
};

const OWNER = {
	avatar: "",
	isOwner: true,
	maxSlots: 1000,
	name: "TEST DATA",
	privateInventory: false,
	steamId: "0",
};

const MINE = {
	badgeYear: null,
	credits: 0,
	equipped: { hat: HAT },
	items: [],
	owned: [HAT],
	progress: {
		battlepassLevel: 0,
		contracts: 5,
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
	seasonProgress: [{ done: 5, itemId: HAT, need: 5, open: true }],
};

const profileOf = ({ user }) => ({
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
	steamId: "0",
	username: null,
});

/** The set for one signed-in test player. */
export const santaHat = (viewer) => () => ({
	reads: {
		"/api/core/viewer": () => ({ ...viewer, profile: profileOf(viewer) }),
		"/api/flair/mine": () => MINE,
		"/api/inventory/items/test-santa-hat": () => ({
			actions: {
				equipSlots: [],
				preview: true,
				primary: null,
				sellable: false,
				sellPrice: 0,
			},
			item: ITEM,
			owner: OWNER,
			serial: 1,
		}),
		"/api/inventory/users/me/items": () => ({
			items: [ITEM],
			limit: 120,
			mode: "inspect",
			owner: OWNER,
			page: 1,
			pages: 1,
			summary: { held: 0, total: 1 },
			total: 1,
		}),
		[MARKET]: (live) => ({
			...live,
			listings: live.listings.map((listing, index) => ({
				...listing,
				seller: {
					...listing.seller,
					avatar: "",
					flair: index === 0 ? { hat: HAT } : null,
					name: index === 0 ? "Wears the hat" : "No hat",
					nameColor: "",
					steamId: "0",
					userId: `test-seller-${index}`,
				},
			})),
		}),
	},
	writes: [],
});
