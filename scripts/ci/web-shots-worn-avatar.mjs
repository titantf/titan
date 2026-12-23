// Test data of a player's own avatar (#1604) for the Web shots workflow, the
// set "worn-avatar" of web-shots-fixtures.mjs: a made-up player wears a hat, a
// frame and a backdrop, is on a play streak and wrote the first post of the
// feed. "refetch" first, on /activity: the account button, its dropdown, the
// phone sheet, the side rail and the post show the same picture.

/** The last id the API takes; no titan.tf player has it. */
const STEAM_ID = "76561199999999999";
const WORN = {
	backdrop: "backdrop-spectrum",
	frame: "frame-laurel",
	hat: "hat-santa-2026",
};
const LEVEL = 42;
const STREAK_DAYS = 12;

const authorOf = ({ user }) => ({
	avatar: "",
	badge: null,
	birthday: false,
	flair: WORN,
	id: user.id,
	legacyId: null,
	level: LEVEL,
	name: user.name,
	nameColor: "",
	plus: false,
	role: "user",
	steamId: STEAM_ID,
	username: null,
});

/** The set for one signed-in test player. */
export const wornAvatar = (viewer) => () => ({
	reads: {
		"/api/core/viewer": () => ({
			...viewer,
			flair: WORN,
			level: LEVEL,
			levelProgress: 0.5,
			profile: {
				activityStreak: 0,
				avatar: "",
				createdAt: null,
				daily: {},
				id: "test-profile",
				legacyId: null,
				name: viewer.user.name,
				nameColor: "",
				plusUntil: null,
				score: 0,
				steamId: STEAM_ID,
				username: null,
			},
			user: { ...viewer.user, steamId: STEAM_ID },
		}),
		"/api/social/feed": (live) => ({
			...live,
			items: live.items.map((item, index) =>
				index === 0
					? {
							...item,
							author: authorOf(viewer),
							html: "<p>Test post</p>",
							message: "Test post",
						}
					: item
			),
		}),
		"/api/social/levels": (live) => ({
			levels: { ...live.levels, [STEAM_ID]: { flair: WORN, level: LEVEL } },
		}),
		"/api/social/streaks": (live) => ({
			streaks: { ...live.streaks, [STEAM_ID]: STREAK_DAYS },
		}),
	},
	writes: [],
});
