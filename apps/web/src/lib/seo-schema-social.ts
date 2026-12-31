import { plainPlayerName } from "@hype/contracts/colour-codes";
import type { FollowCounts } from "@hype/contracts/follows";
import type { GuildDetail } from "@hype/contracts/guilds";
import type {
	FeedPost,
	PrivateProfile,
	ProfileView,
} from "@/components/social/types";
import { absoluteUrl, describe } from "@/lib/seo";
import {
	compact,
	forumPostingNode,
	personNode,
	profilePageNode,
	type SchemaNode,
} from "@/lib/seo-schema";

/**
 * Search metadata and schema.org nodes for the player pages: profiles,
 * feed posts and guilds. Pure functions of the API answers the pages
 * already read, so they are tested with fixtures of the contract shapes.
 */

const NUMBER = new Intl.NumberFormat("en-US");
const MONTH = new Intl.DateTimeFormat("en-US", {
	month: "short",
	timeZone: "UTC",
	year: "numeric",
});

/** 12345 -> "12,345". */
export const count = (value: number) => NUMBER.format(value);

/** An ISO date -> "Mar 2015"; null for a missing or broken date. */
export function monthYear(iso: string | null | undefined): string | null {
	if (!iso) {
		return null;
	}
	const date = new Date(iso);
	return Number.isNaN(date.getTime()) ? null : MONTH.format(date);
}

/** "1 post" / "3 posts". */
export const plural = (value: number, one: string, many = `${one}s`) =>
	`${count(value)} ${value === 1 ? one : many}`;

/** The two-shaped answer of `/api/social/profiles/:steamId`. */
export type ProfileRead = ProfileView | PrivateProfile;

/** A profile the viewer may see in full (not the private stub). */
export const isFullProfile = (data: ProfileRead): data is ProfileView =>
	"stats" in data;

/** Posts, threads and comments the player wrote, feed and forum. */
export const writtenCount = (view: ProfileView) =>
	view.activity.posts +
	view.activity.threads +
	view.activity.comments +
	view.activity.forumComments;

/**
 * A profile with nothing on it for a search result: never played on the
 * servers, wrote nothing, shows no items and has no bio.
 */
export function isThinProfile(view: ProfileView, bio: string): boolean {
	return (
		!view.stats.hoursPlayed &&
		writtenCount(view) === 0 &&
		view.featuredItems.length === 0 &&
		!bio
	);
}

export interface ProfileSeo {
	description: string;
	noindex: boolean;
	title: string;
}

/**
 * Title, description and robots of a profile. `bio` is the bio as plain text
 * (spoilers masked). Private and thin profiles stay out of search.
 */
export function profileSeo(data: ProfileRead, bio: string): ProfileSeo {
	const { name } = data.user;
	const title = `${name} · Profiles`;
	if (!isFullProfile(data) || data.isPrivate) {
		return {
			description: `${name}'s titan.tf profile is private.`,
			noindex: true,
			title,
		};
	}
	const facts = [`level ${count(data.user.level)}`];
	const { overall } = data.ranking;
	if (overall.rank > 0) {
		facts.push(`rank ${count(overall.rank)} of ${count(overall.total)}`);
	}
	const hours = Math.round(data.stats.hoursPlayed ?? 0);
	if (hours > 0) {
		facts.push(`${plural(hours, "hour")} played`);
	}
	const enlisted = monthYear(data.enlisted.at);
	if (enlisted) {
		facts.push(`enlisted ${enlisted}`);
	}
	const lead = `${name} on titan.tf: ${facts.join(", ")}.`;
	return {
		description: describe(bio ? `${lead} ${bio}` : lead),
		noindex: isThinProfile(data, bio),
		title,
	};
}

/** The ProfilePage node of a full profile, with the counts the page shows. */
export function profileNode(
	view: ProfileView,
	bio: string,
	follows: FollowCounts | null
): SchemaNode {
	return profilePageNode({
		avatar: view.user.avatar,
		joinedAt: view.enlisted.at,
		name: view.user.name,
		received: { FollowAction: follows?.followers },
		steamId: view.user.steamId,
		text: bio ? describe(bio, 500) : null,
		written: { WriteAction: writtenCount(view) },
	});
}

/** The title of a feed post: whose post it is, or the headline it carries. */
export function postTitle(post: FeedPost): string {
	if (post.page) {
		return post.page.title;
	}
	if (post.news) {
		return post.news.title;
	}
	if (post.event) {
		return post.event.title;
	}
	const name = plainPlayerName(post.author?.name);
	return name ? `Post by ${name}` : "Post";
}

/**
 * A player's feed post as a SocialMediaPosting (Google's discussion markup
 * takes it like a forum posting). Null for bot and system posts, which have
 * no player as author, and for a post with no text.
 */
export function socialPostingNode(
	post: FeedPost,
	text: string,
	path: string
): SchemaNode | null {
	if (!post.author || post.news || !text) {
		return null;
	}
	const node = forumPostingNode({
		author: post.author,
		commentCount: post.commentCount,
		dateModified: post.editedAt,
		datePublished: post.createdAt,
		headline: text,
		image: post.attachments?.[0]?.url,
		likeCount: post.likeCount,
		path,
		text,
	});
	return { ...node, "@type": "SocialMediaPosting" };
}

/** The title and description of a guild's HQ page. */
export function guildSeo({ guild }: GuildDetail): {
	description: string;
	title: string;
} {
	const facts = [
		`${count(guild.memberCount)} of ${count(guild.memberCap)} members`,
		`${count(Math.round(guild.score))} XP`,
	];
	if (guild.position) {
		facts.push(`rank ${count(guild.position)} on the guild board`);
	}
	const hours = Math.round(guild.playtimeHours);
	if (hours > 0) {
		facts.push(`${plural(hours, "hour")} played`);
	}
	const founded = monthYear(guild.createdAt);
	if (founded) {
		facts.push(`founded ${founded}`);
	}
	const lead = `${guild.name} (${guild.tag}), a titan.tf guild: ${facts.join(", ")}.`;
	const about = guild.description.trim();
	return {
		description: describe(about ? `${lead} ${about}` : lead),
		title: `[${guild.tag}] ${guild.name} · Guilds`,
	};
}

/** A guild as an Organization (a club of players) with its members. */
export function guildNode({ guild, members }: GuildDetail): SchemaNode {
	return compact({
		"@type": "Organization",
		alternateName: `[${guild.tag}]`,
		description: guild.description.trim() || undefined,
		foundingDate: guild.createdAt,
		member: members.map((member) => personNode(member)),
		name: guild.name,
		url: absoluteUrl(`/guilds/${encodeURIComponent(guild.tag)}`),
	});
}
