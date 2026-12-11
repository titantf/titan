// Work package: forum. Legacy MySQL table map, split from ./forum.
/* -------------------------------------------------------------------------- */
/* Legacy table map (consumed by the migration tooling).                       */
/* `steamid` columns hold Steam3 strings: resolve to the User `_id` (and, where */
/* the model has `steamId`, also write the SteamID64 there).                   */
/* Counters/caches are not imported: run the `forum-reindex` job afterwards.   */
/* -------------------------------------------------------------------------- */
export const forumLegacyTableMap = {
	forum_category: {
		collection: "forum_categories",
		fields: {
			color: "color",
			description: "description",
			icon: "icon",
			id: "legacyId",
			name: "name",
			priority: "priority",
		},
		model: "ForumCategory",
		refs: {},
	},
	forum_comment: {
		collection: "forum_comments",
		fields: {
			date: "createdAt",
			deleted: "deleted",
			id: "legacyId",
			message: "message", // unescape mysql escapes (\' \" \n)
			reply: "parentId", // 0 → unset
			steamid: "authorId", // + steamId (SteamID64)
			thread_id: "threadId",
		},
		model: "ForumComment",
		refs: {
			reply: "ForumComment",
			steamid: "User",
			thread_id: "ForumThread",
		},
	},
	forum_comment_likes: {
		collection: "forum_comment_likes",
		fields: {
			comment_id: "commentId",
			date: "createdAt",
			id: "legacyId",
			steamid: "userId",
		},
		model: "ForumCommentLike",
		refs: { comment_id: "ForumComment", steamid: "User" },
	},
	forum_tag: {
		collection: "forum_tags",
		fields: { tag: "categoryId", thread_id: "threadId" },
		model: "ForumTag",
		refs: { tag: "ForumCategory", thread_id: "ForumThread" },
	},
	forum_thread: {
		collection: "forum_threads",
		fields: {
			date: "createdAt", // also seed lastActivityAt
			deleted: "deleted",
			id: "legacyId",
			locked: "locked", // tinyint → boolean
			message: "message", // unescape mysql escapes, strip \r
			pinned: "pinned", // tinyint → boolean
			poll: "pollId", // 0 → unset
			score: "score",
			steamid: "authorId", // + steamId (SteamID64)
			title: "title", // unescape \' \"
		},
		model: "ForumThread",
		refs: { poll: "Poll", steamid: "User" },
	},
	forum_thread_reaction: {
		collection: "forum_reactions",
		fields: {
			date: "createdAt",
			id: "legacyId",
			reaction: "emoteId",
			steamid: "userId",
			thread_id: "threadId",
		},
		model: "ForumReaction",
		refs: { reaction: "Emote", steamid: "User", thread_id: "ForumThread" },
	},
	forum_thread_subscribed: {
		collection: "forum_subscriptions",
		fields: {
			date: "createdAt",
			id: "legacyId",
			steamid: "userId",
			thread_id: "threadId",
		},
		model: "ForumSubscription",
		refs: { steamid: "User", thread_id: "ForumThread" },
	},
	forum_view: {
		collection: "forum_views",
		fields: { date: "createdAt", steamid: "userId", thread_id: "threadId" },
		model: "ForumView",
		refs: { steamid: "User", thread_id: "ForumThread" },
	},
	poll: {
		collection: "polls",
		fields: {
			date: "createdAt",
			id: "legacyId",
			length: "length",
			question: "question",
			steamid: "userId", // + steamId (SteamID64); threadId back-filled from forum_thread.poll
		},
		model: "Poll",
		refs: { steamid: "User" },
	},
	poll_option: {
		collection: "poll_options",
		fields: {
			id: "legacyId", // also copy into `position` to keep legacy id-ASC order
			name: "name",
			poll: "pollId",
		},
		model: "PollOption",
		refs: { poll: "Poll" },
	},
	poll_result: {
		collection: "poll_votes",
		fields: {
			date: "createdAt",
			id: "legacyId",
			poll: "pollId",
			selected: "optionId",
			steamid: "userId",
		},
		model: "PollVote",
		refs: { poll: "Poll", selected: "PollOption", steamid: "User" },
	},
} as const;
