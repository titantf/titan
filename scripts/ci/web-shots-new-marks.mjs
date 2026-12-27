// Test data of the "New" marks (#2914) for the Web shots workflow, two sets of
// web-shots-fixtures.mjs: "new-marks" is a made-up player from the old site, for
// whom every page and setting of the last 30 days is new, and "new-marks-joined"
// one whose account was made a moment ago, for whom nothing is. What the page
// says was opened is kept on the made-up account, so after
// `store:titan:seen-badges=[]` and `reload` the browser is a second device.
// Put these after another set, such as "game-settings new-marks".

const SEEN = /^\/api\/core\/seen-badges$/;

/** A profile as in the viewer payload; an account from the old site has no date. */
const profileOf = (createdAt) => ({
	activityStreak: 0,
	avatar: "",
	createdAt,
	daily: {},
	id: "test-profile",
	legacyId: null,
	name: "TEST DATA",
	nameColor: "",
	plusUntil: null,
	score: 0,
	steamId: "0",
	username: null,
});

const newMarks = (viewer, madeAt) => () => {
	const seen = new Set();
	return {
		reads: {
			"/api/core/viewer": () => ({
				...viewer,
				profile: profileOf(madeAt()),
				seenBadges: [...seen],
			}),
		},
		writes: [
			{
				answer: (_match, body) => {
					for (const id of body?.ids ?? []) {
						seen.add(id);
					}
					return { seenBadges: [...seen] };
				},
				method: "PUT",
				path: SEEN,
			},
		],
	};
};

/** The sets by name, for one signed-in test player. */
export const newMarkSets = (viewer) => ({
	"new-marks": newMarks(viewer, () => null),
	"new-marks-joined": newMarks(viewer, () => new Date().toISOString()),
});
