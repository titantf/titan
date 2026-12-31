// Work package: social
//
// Activity feed, posts/comments, blog, patches, follows, profiles.
// Mounted at /api/social by ./index.ts (pre-wired).
import { Hono } from "hono";

import type { AppEnv } from "../lib/http";
import { blockRoutes } from "./social/blocks";
import { blogRoutes } from "./social/blog";
import { blogDraftRoutes } from "./social/blog-drafts";
import { countRoutes } from "./social/counts";
import { draftRoutes } from "./social/drafts";
import { editRoutes } from "./social/edits";
import { feedRoutes } from "./social/feed";
import { followRoutes } from "./social/follows";
import { friendRoutes } from "./social/friends";
import { gifRoutes } from "./social/gifs";
import { groupChatRoutes } from "./social/group-chats";
import { insightRoutes } from "./social/insights";
import { levelRoutes } from "./social/levels";
import { linkCardRoutes } from "./social/link-cards";
import { messageRoutes } from "./social/messages";
import { newsRoutes } from "./social/news";
import { pageMentionRoutes } from "./social/page-mentions";
import { playerCardRoutes } from "./social/players";
import { postAwardRoutes } from "./social/post-awards";
import { postExtraRoutes } from "./social/post-extras";
import { profileBackgroundRoutes } from "./social/profile-background";
import { profileBanRoutes } from "./social/profile-bans";
import { profileContractRoutes } from "./social/profile-contracts";
import { profileInsightRoutes } from "./social/profile-insights";
import { profileMissionBookRoutes } from "./social/profile-mission-book";
import { profileMissionListRoutes } from "./social/profile-mission-list";
import { profileRoutes } from "./social/profiles";
import { repostRoutes } from "./social/reposts";
import { rssRoutes } from "./social/rss";
import { socialStaffRoutes } from "./social/staff";
import { staffNewsRoutes } from "./social/staff-news";
import { staffWriterRoutes } from "./social/staff-writers";
import { streakRoutes } from "./social/streaks";

export const socialRoutes = new Hono<AppEnv>()
	.route("/", feedRoutes)
	// Polls in posts (#354) and paid highlights (#345).
	.route("/", postExtraRoutes)
	// Awards on posts (#172); those of forum threads are in ./forum/awards.
	.route("/", postAwardRoutes)
	// Edit history and comment edits (#908).
	.route("/", editRoutes)
	// Reposting a post and undoing it (#789); a quote is a post of ./feed.
	.route("/", repostRoutes)
	.route("/", insightRoutes)
	// A player's own Insights page (#924).
	.route("/insights", profileInsightRoutes)
	.route("/", blogRoutes)
	// Blog posts by community writers, before staff publish them (#232).
	.route("/blog-drafts", blogDraftRoutes)
	.route("/", newsRoutes)
	.route("/", linkCardRoutes)
	// Live cards of the pages a text names, and their search (#1757).
	.route("/", pageMentionRoutes)
	.route("/follows", followRoutes)
	// Friends list and friend requests (#149).
	.route("/friends", friendRoutes)
	.route("/blocks", blockRoutes)
	// Private messages between two players (#249).
	.route("/messages", messageRoutes)
	// The chat of a guild, and groups of players (#1964).
	.route("/group-chats", groupChatRoutes)
	// Posts not sent yet, for their writer only (#240).
	.route("/drafts", draftRoutes)
	// The GIF picker of the composers (#239).
	.route("/gifs", gifRoutes)
	// A phone's copy of a profile background on another site (#1459).
	.route("/profiles", profileBackgroundRoutes)
	// A player's public ban history (#433), the profile's "Ban history" card.
	.route("/profiles", profileBanRoutes)
	// The Contracts tab of a profile (#3638).
	.route("/profiles", profileContractRoutes)
	// The MvM Book of a player (#4074).
	.route("/profiles", profileMissionBookRoutes)
	.route("/profiles", profileMissionListRoutes)
	.route("/profiles", profileRoutes)
	.route("/rss", rssRoutes)
	// Likes and comment counts of the posts on screen (#1567).
	.route("/counts", countRoutes)
	.route("/levels", levelRoutes)
	.route("/players", playerCardRoutes)
	.route("/streaks", streakRoutes)
	// Staff console posts manager (mod and up).
	.route("/staff", socialStaffRoutes)
	// Staff console news manager: /staff/blog and /staff/patches.
	.route("/staff", staffNewsRoutes)
	// Writers and their posts: /staff/blog-drafts and /staff/blog-writers.
	.route("/staff", staffWriterRoutes);
