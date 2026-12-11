// Work package: social. Legacy MySQL table map, split from ./social.
/* -------------------------------------------------------------------------- */
/* Legacy table map (consumed by the migration tooling).                       */
/* -------------------------------------------------------------------------- */
export interface SocialLegacyTable {
	collection: string;
	/** legacy column → new field (null = dropped / derived, see comment). */
	fields: Record<string, string | null>;
	model: string;
	/** Notes for the importer (value transforms). */
	notes?: string;
	/** legacy column → referenced model (Steam3 steamid columns → "User"). */
	refs: Record<string, string>;
}

const STEAMID_NOTE =
	"steamid columns are Steam3 '[U:1:N]': resolve to User._id (via Profile.steamId = toSteamId64) and store SteamID64 in the *SteamId field. Unix INT dates → Date.";

export const socialLegacyTableMap: Record<string, SocialLegacyTable> = {
	blog: {
		collection: "blog_posts",
		fields: {
			banner: "banner",
			content: "content",
			date: "publishedAt", // also copy to createdAt
			id: "legacyId",
			patch_id: "patchId", // 0 → unset
			pinned: "pinned", // tinyint → Boolean
			steamid: "authorId", // + authorSteamId
			title: "title",
			visible: "visible", // tinyint → Boolean
		},
		model: "BlogPost",
		notes: `${STEAMID_NOTE} feedPostId = the post with type 9 and message = blog.id. viewCount = COUNT(blog_view). Unescape \\' \\" \\r \\n sequences in title/content.`,
		refs: { patch_id: "Patch", steamid: "User" },
	},
	blog_view: {
		collection: "blog_views",
		fields: {
			blog_id: "blogId",
			date: "createdAt",
			steamid: "userId", // + steamId
		},
		model: "BlogView",
		notes: `${STEAMID_NOTE} No PK in legacy (no legacyId); dedupe on (blog_id, steamid).`,
		refs: { blog_id: "BlogPost", steamid: "User" },
	},
	comment: {
		collection: "social_comments",
		fields: {
			date: "createdAt",
			deleted: "deleted",
			id: "legacyId",
			message: "message",
			post_id: "postId",
			steamid: "authorId", // + authorSteamId
		},
		model: "Comment",
		notes: `${STEAMID_NOTE} likeCount = COUNT(comment_likes).`,
		refs: { post_id: "Post", steamid: "User" },
	},
	comment_likes: {
		collection: "social_comment_likes",
		fields: {
			comment_id: "commentId",
			date: "createdAt",
			id: "legacyId",
			steamid: "userId", // + steamId
		},
		model: "CommentLike",
		notes: STEAMID_NOTE,
		refs: { comment_id: "Comment", steamid: "User" },
	},
	patch: {
		collection: "patches",
		fields: {
			banner: "banner",
			blog_id: "blogId", // 0 → unset
			content: "content",
			date: "publishedAt", // also copy to createdAt
			id: "legacyId",
			number: "number",
			pinned: "pinned",
			steamid: "authorId", // + authorSteamId
			title: "title",
			visible: "visible",
		},
		model: "Patch",
		notes: `${STEAMID_NOTE} feedPostId = the post with type 10 and message = patch.id. viewCount = COUNT(patch_view). Content was double-escaped: unescape \\' \\" \\r \\n.`,
		refs: { blog_id: "BlogPost", steamid: "User" },
	},
	patch_view: {
		collection: "patch_views",
		fields: {
			date: "createdAt",
			patch_id: "patchId",
			steamid: "userId", // + steamId
		},
		model: "PatchView",
		notes: `${STEAMID_NOTE} No PK in legacy; dedupe on (patch_id, steamid).`,
		refs: { patch_id: "Patch", steamid: "User" },
	},
	post: {
		collection: "social_posts",
		fields: {
			date: "createdAt",
			deleted: "deleted",
			id: "legacyId",
			message: "message", // raw; system kinds also get `payload` (parseLegacyPostPayload in ../lib/legacy-post.ts, the importer's `post` rule)
			steamid: "authorId", // '0' → unset (system post); + authorSteamId
			type: "kind", // via postKindFromLegacy
		},
		model: "Post",
		notes: `${STEAMID_NOTE} likeCount = COUNT(post_likes); commentCount = COUNT(comment WHERE deleted = 0). For kinds blog/patch set refType/refId to the imported BlogPost/Patch _id.`,
		refs: { steamid: "User" },
	},
	post_likes: {
		collection: "social_post_likes",
		fields: {
			date: "createdAt",
			id: "legacyId",
			post_id: "postId",
			steamid: "userId", // + steamId
		},
		model: "PostLike",
		notes: STEAMID_NOTE,
		refs: { post_id: "Post", steamid: "User" },
	},
	post_subscribed: {
		collection: "social_post_subscriptions",
		fields: {
			date: "createdAt",
			id: "legacyId",
			post_id: "postId",
			steamid: "userId", // + steamId
		},
		model: "PostSubscription",
		notes: STEAMID_NOTE,
		refs: { post_id: "Post", steamid: "User" },
	},
	profile_comment: {
		collection: "profile_comments",
		fields: {
			date: "createdAt",
			deleted: "deleted",
			id: "legacyId",
			message: "message",
			steamid: "authorId", // + authorSteamId
			target: "targetId", // + targetSteamId
		},
		model: "ProfileComment",
		notes: STEAMID_NOTE,
		refs: { steamid: "User", target: "User" },
	},
};
