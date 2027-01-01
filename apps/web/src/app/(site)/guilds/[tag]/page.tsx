import type { GuildContractWeek } from "@hype/contracts/guild-contracts";
import type { GuildPool } from "@hype/contracts/guild-pool";
import type { GuildRivalTrophies } from "@hype/contracts/guild-rivals";
import type { GuildActivity } from "@hype/contracts/guild-social";
import type { GuildDetail, GuildSummary } from "@hype/contracts/guilds";
import type { PageResult } from "@hype/contracts/pagination";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";

import type { GiveawayRow } from "@/components/casino/types";
import type { EventItem } from "@/components/events/types";
import { guildEventsRange } from "@/components/events/utils";
import { GuildHqLive } from "@/components/guilds-hq/live/guild-hq-live";
import type { GuildPostsPage } from "@/components/guilds-hq/live/guild-posts";
import type { TradePostPage } from "@/components/market/posts/types";
import { breadcrumbList, JsonLd } from "@/components/seo/json-ld";
import { apiGetForPage, apiGetOrNull } from "@/lib/api";
import { pageMetadata } from "@/lib/seo";
import { guildNode, guildSeo } from "@/lib/seo-schema-social";

/** Same shape the API accepts (2 to 5 letters or digits, any case). */
const TAG_RE = /^[A-Za-z0-9]{2,5}$/;

/** Lines of the guild log on the page; the whole log is on /activity. */
const LOG_LINES = 8;

/** Guild posts on the page; as GUILD_POSTS_FIRST of the list. */
const POSTS = 5;

/** Guild-only trade posts on the page; as GUILD_TRADE_POSTS of the list. */
const TRADE_POSTS = 5;

const MINUTE_MS = 60_000;

interface Props {
	params: Promise<{ tag: string }>;
}

/** Request-cached so generateMetadata and the page share one API call. */
const load = cache(async (tag: string) => {
	if (!TAG_RE.test(tag)) {
		notFound();
	}
	return await apiGetForPage<GuildDetail>(
		`/api/guilds/${encodeURIComponent(tag.toUpperCase())}`
	);
});

/** The HQ's address: the tag as the guild spells it (upper case). */
const hqPath = (tag: string) => `/guilds/${encodeURIComponent(tag)}`;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const detail = await load((await params).tag);
	return pageMetadata({
		...guildSeo(detail),
		image: null,
		path: hqPath(detail.guild.tag),
	});
}

/**
 * /guilds/[tag]: the guild HQ (banner, all time numbers, picked contracts,
 * rival and trophies for members, posts, members, log). Members, invites, ranks and settings are on /guilds/[tag]/manage.
 */
export default async function GuildPage({ params }: Props) {
	const detail = await load((await params).tag);
	// One clock for the server render and the browser (whole minutes).
	const nowMs = Math.floor(Date.now() / MINUTE_MS) * MINUTE_MS;
	// The week's picked contracts, the rival and the trophies are for members and root.
	const api = `/api/guilds/${encodeURIComponent(detail.guild.tag)}`;
	const member = Boolean(detail.viewer.rank) || detail.viewer.staff.manage;
	const own = detail.viewer.guildTag === detail.guild.tag;
	const [
		contracts,
		rivalTrophies,
		activity,
		posts,
		board,
		giveaways,
		events,
		pool,
		tradePosts,
	] = await Promise.all([
		member ? apiGetOrNull<GuildContractWeek>(`${api}/contracts`) : null,
		member ? apiGetOrNull<GuildRivalTrophies>(`${api}/rival-trophies`) : null,
		apiGetOrNull<GuildActivity>(`${api}/activity`, { limit: LOG_LINES }),
		apiGetOrNull<GuildPostsPage>(`${api}/posts`, { limit: POSTS }),
		// Only its total is used: "#3 of 24 guilds".
		apiGetOrNull<PageResult<GuildSummary>>("/api/guilds", { limit: 1 }),
		own
			? apiGetOrNull<{ items: GiveawayRow[] }>("/api/casino/giveaways")
			: null,
		own
			? apiGetOrNull<{ items: EventItem[] }>(
					"/api/events/range",
					guildEventsRange(nowMs)
				)
			: null,
		own ? apiGetOrNull<GuildPool>("/api/casino/guild-pool") : null,
		own
			? apiGetOrNull<TradePostPage>("/api/market/posts", {
					guild: "1",
					limit: TRADE_POSTS,
				})
			: null,
	]);
	const { guild } = detail;
	return (
		<>
			<JsonLd
				data={[
					guildNode(detail),
					breadcrumbList([
						{ name: "Guilds", path: "/guilds" },
						{ name: `[${guild.tag}] ${guild.name}`, path: hqPath(guild.tag) },
					]),
				]}
			/>
			<GuildHqLive
				activity={activity}
				boardTotal={board?.total ?? null}
				contracts={contracts}
				detail={detail}
				events={events}
				giveaways={
					giveaways && {
						// Only the members of the guild are sent these.
						items: giveaways.items.filter((giveaway) => giveaway.guild),
					}
				}
				nowMs={nowMs}
				pool={pool}
				posts={posts}
				rivalTrophies={rivalTrophies}
				tradePosts={tradePosts}
			/>
		</>
	);
}
