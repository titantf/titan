// Test data of editing a post with pictures (#1574) for the Web shots
// workflow, the set "post-edit" of web-shots-fixtures.mjs: a made-up player's
// post is first in the feed. "refetch" first, on /activity. A save is kept in
// this browser only, so a "reload" (then wait:31000 and "refetch") reads it
// back. The words and the order that were saved go to the log.

const MAPS = "https://media.titan.tf/maps";
/** Pictures of maps, from the live map pages. */
const PICTURES = [
	`${MAPS}/mvm_ma_ep15_3_v5a/scraped/gamebanana-0086fd7ffeda.webp`,
	`${MAPS}/mvm_ma_ep8_3_v4/scraped/gamebanana-90fc738a0568.webp`,
	`${MAPS}/mvm_ma_ep4_3_v5/scraped/gamebanana-c899c8476934.webp`,
];
/** What the `picture:` step of web-shots.mjs adds. */
export const ADDED = `${MAPS}/mvm_skullcove/uploads/5fd8bc6f7cca.webp`;

/** An id no post has. */
const POST_ID = "000000000000000000001574";
const EDIT = new RegExp(`^/api/social/posts/${POST_ID}$`);
const UPLOAD = /^\/api\/media\/uploads$/;
const PICTURE = /!\[\]\((\S+)\)/g;
const MEBIBYTE = 1_048_576;

const messageOf = (urls) =>
	["TEST DATA: a post with pictures", ...urls.map((url) => `![](${url})`)].join(
		"\n\n"
	);
const htmlOf = (message) =>
	message
		.split("\n\n")
		.map((part) => `<p>${part.replace(PICTURE, '<img src="$1" alt="">')}</p>`)
		.join("");

/** A made-up player's post, first in the feed. */
export const postOf = ({ user }, message, editedAt) => ({
	allowReactions: false,
	approveReplies: false,
	author: {
		avatar: "",
		badge: null,
		birthday: false,
		contributor: null,
		flair: null,
		guild: null,
		id: user.id,
		legacyId: null,
		level: 1,
		name: user.name,
		nameColor: "",
		plus: false,
		role: "user",
		steamId: "0",
		tags: null,
		username: null,
	},
	canDelete: true,
	canEdit: true,
	canModerate: false,
	canReply: true,
	canReport: false,
	commentCount: 0,
	createdAt: new Date(Date.now() - 60_000).toISOString(),
	deleted: 0,
	editedAt,
	event: null,
	guestbook: null,
	guild: null,
	homePinned: false,
	html: htmlOf(message),
	id: POST_ID,
	kind: "post",
	likeCount: 0,
	liked: false,
	linkCard: null,
	message,
	news: null,
	replyAudience: "anyone",
	subscribed: false,
});

/** The set for one signed-in test player. */
export const postEdit = (viewer) => () => {
	let post = postOf(viewer, messageOf(PICTURES), null);
	return {
		reads: {
			"/api/core/viewer": () => viewer,
			"/api/media/uploads/status": () => ({
				enabled: true,
				limits: {
					animatedBytes: 5 * MEBIBYTE,
					perDay: 100,
					perHour: 30,
					stillBytes: 8 * MEBIBYTE,
				},
			}),
			"/api/social/feed": (live, query) =>
				query.has("after") || query.has("cursor")
					? { ...live, items: [] }
					: { ...live, items: [post], pinned: [], threads: [] },
		},
		writes: [
			{
				answer: () => ({
					animated: false,
					bytes: MEBIBYTE,
					height: 1080,
					id: "test-upload",
					type: "image/webp",
					url: ADDED,
					width: 1920,
				}),
				method: "POST",
				path: UPLOAD,
			},
			{
				answer: (_match, { content }) => {
					post = postOf(viewer, content, new Date().toISOString());
					const maps = Array.from(
						content.matchAll(PICTURE),
						([, url]) => url.split("/")[4]
					);
					console.log(`saved in this browser, in order: ${maps.join(", ")}`);
					return { post };
				},
				method: "PATCH",
				path: EDIT,
			},
		],
	};
};
