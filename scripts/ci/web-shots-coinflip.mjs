// Test data of a coinflip that settles while the page is open (#1761) for the
// Web shots workflow, the set "coinflip-settles" of web-shots-fixtures.mjs.
// Use it with /arcade/coinflips/297, or put another open lobby's number here:
// the page is that live lobby, and after a while a made-up player joins it,
// in this browser only. "coinflips-open" and "coinflips-none" are the list on
// /arcade/coinflips for a signed-in test player, with one open flip and without.

const LOBBY = "/api/coinflip/coinflips/297";
/** The made-up player joins this long after the page first asked. */
const JOINED_AFTER = 20_000;

const PLAYER = {
	avatar: "",
	name: "Test Player",
	nameColor: "",
	steamId: "76561197960265729",
	userId: "test-player",
};

const coinflipSettles = () => {
	let first = 0;
	return {
		reads: {
			[LOBBY]: (live) => {
				first ||= Date.now();
				if (live.ended || Date.now() - first < JOINED_AFTER) {
					return live;
				}
				return {
					...live,
					ended: true,
					endedAt: new Date().toISOString(),
					participant: PLAYER,
					participantItems: live.hostItems.map((item) => ({
						...item,
						id: `test-${item.id}`,
					})),
					participantSum: live.hostSum,
					serverSeed: "test-data",
					total: live.hostSum * 2,
					winner: PLAYER,
					winningSide: live.participantSide,
				};
			},
		},
		writes: [],
	};
};

/** The live list for a test player, with one made-up open flip or none. */
const coinflipList = (viewer, open) => () => ({
	reads: {
		"/api/coinflip/coinflips": (live) => ({
			...live,
			open: open
				? [
						{
							coins: 250,
							commentCount: 0,
							createdAt: new Date().toISOString(),
							ended: false,
							endedAt: null,
							hash: "test-data",
							host: PLAYER,
							hostItems: [],
							hostSide: 1,
							hostSum: 0,
							id: "test-flip",
							number: live.latest + 1,
							participant: null,
							participantSide: 2,
							participantSum: 0,
							total: 0,
							winner: null,
							winningSide: null,
						},
					]
				: [],
		}),
		"/api/core/viewer": () => viewer,
	},
	writes: [],
});

export const coinflipSets = (viewer) => ({
	"coinflip-settles": coinflipSettles,
	"coinflips-none": coinflipList(viewer, false),
	"coinflips-open": coinflipList(viewer, true),
});
