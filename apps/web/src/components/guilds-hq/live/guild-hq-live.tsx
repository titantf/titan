"use client";

import type { GuildContractWeek } from "@hype/contracts/guild-contracts";
import type { GuildRivalTrophies } from "@hype/contracts/guild-rivals";
import type { GuildActivity } from "@hype/contracts/guild-social";
import type { GuildDetail } from "@hype/contracts/guilds";
import { guildCan } from "@hype/contracts/guilds-limits";
import { Button } from "@hype/ui/components/button";
import { MessagesSquareIcon } from "lucide-react";
import type { Route } from "next";
import dynamic from "next/dynamic";
import Link from "next/link";
import { type ComponentProps, useMemo } from "react";

import { TodoMark } from "@/components/site/section-count";
import { SectionVisit } from "@/components/site/section-visit";
import { MoreByButton } from "@/components/updates/more-by-button";

import type { GuildLinks } from "../guilds-nav";
import { HqView } from "../hq/hq-view";
import { activityFrom } from "./activity-from";
import type { GuildEvents as Events } from "./guild-events";
import type { GuildGiveaways as Giveaways } from "./guild-giveaways";
import type { GuildPool as Pool } from "./guild-pool";
import { GuildPosts, type GuildPostsPage } from "./guild-posts";
import type { GuildTradePosts as TradePosts } from "./guild-trade-posts";
import { hqFromDetail } from "./hq-from-detail";
import { hqRivalParts } from "./rival-trophies";
import { withoutViewer } from "./without-viewer";

/*
 * A viewer gets one or the other: the week's contracts as a member, join and
 * sign-in as anyone else. Each is a chunk of its own and still renders on the
 * server.
 */
const GuildActions = dynamic(() =>
	import("@/components/guilds/guild-actions").then((m) => m.GuildActions)
);
const MyGuildContracts = dynamic(() =>
	import("./my-guild-contracts").then((m) => m.MyGuildContracts)
);
/* Members only: the events the guild plans for itself (#6338). */
const GuildEvents = dynamic(() =>
	import("./guild-events").then((m) => m.GuildEvents)
);
/* Members only: the giveaways of the guild that run now (#6337). */
const GuildGiveaways = dynamic(() =>
	import("./guild-giveaways").then((m) => m.GuildGiveaways)
);
/* Members only: the items they put together to give away (#6339). */
const GuildPool = dynamic(() =>
	import("./guild-pool").then((m) => m.GuildPool)
);
/* Members only: the trade posts that are for the guild alone (#6340). */
const GuildTradePosts = dynamic(() =>
	import("./guild-trade-posts").then((m) => m.GuildTradePosts)
);
/* Root in a guild they are not in: the same cards, nothing to take. */
const GuildContractsLive = dynamic(() =>
	import("./guild-contracts-live").then((m) => m.GuildContractsLive)
);

const guildHref = (tag: string) => `/guilds/${encodeURIComponent(tag)}`;

/**
 * /guilds/[tag]: the guild HQ for a real guild. The guild, its owner, its
 * members and the viewer come from the API; members also get the week's
 * picked guild contracts (pick and pin for officers and the owner). The log
 * is what the server recorded, newest lines only. Members also get this
 * week's rival and the trophy shelf (looks only). The guild's level comes from
 * its guild XP and everyone sees it. The week's points are absent until the
 * guild weekly system sends them, so the page draws none. `nowMs` comes from the server so both renders match.
 */
export function GuildHqLive({
	activity = null,
	boardTotal = null,
	contracts = null,
	detail,
	events = null,
	giveaways = null,
	nowMs,
	pool = null,
	posts = null,
	rivalTrophies = null,
	tradePosts = null,
}: {
	/** The newest lines of the guild log; null when it was not read. */
	activity?: GuildActivity | null;
	/** Guilds on the board, for "#3 of 24"; null when it was not read. */
	boardTotal?: number | null;
	/** This week's picked contracts; null for a viewer who may not read them. */
	contracts?: GuildContractWeek | null;
	detail: GuildDetail;
	/** The coming events of the guild alone; null when they were not read. */
	events?: ComponentProps<typeof Events>["initial"];
	/** The running guild-only giveaways; null when they were not read. */
	giveaways?: ComponentProps<typeof Giveaways>["initial"];
	nowMs: number;
	/** The prize pool; null when it was not read. */
	pool?: ComponentProps<typeof Pool>["initial"];
	/** The newest guild posts; null when they were not read. */
	posts?: GuildPostsPage | null;
	/** This week's rival and the shelf; null for a viewer who may not read them. */
	rivalTrophies?: GuildRivalTrophies | null;
	/** The guild-only trade posts; null when they were not read. */
	tradePosts?: ComponentProps<typeof TradePosts>["initial"];
}) {
	const { guild, viewer } = detail;
	const hq = useMemo(
		() =>
			hqFromDetail(
				detail,
				{
					...(activity ? { activity: activityFrom(activity.items) } : {}),
					...(rivalTrophies ? hqRivalParts(rivalTrophies) : {}),
				},
				nowMs,
				boardTotal
			),
		[activity, boardTotal, detail, nowMs, rivalTrophies]
	);
	const links: GuildLinks = {
		board: "/guilds",
		hq: viewer.guildTag ? guildHref(viewer.guildTag) : null,
		log: `${guildHref(guild.tag)}/activity`,
		manage: `${guildHref(guild.tag)}/manage`,
		// Last week's results of the viewer's own guild (members only).
		results: viewer.guildTag ? `${guildHref(viewer.guildTag)}/results` : null,
	};
	const own = viewer.guildTag === guild.tag;
	// Members go to their chat (#1964) and the manage page (members, invites,
	// leave), root to the manage page of every guild; everyone else gets the core's join, sign-in and staff buttons.
	const header =
		viewer.rank || viewer.staff.manage ? (
			<>
				{own ? (
					<Button
						nativeButton={false}
						render={<Link href="/messages/guild" />}
						size="sm"
						variant="secondary"
					>
						<MessagesSquareIcon />
						Chat
					</Button>
				) : null}
				<Button
					nativeButton={false}
					render={<Link href={links.manage as Route} />}
					size="sm"
					variant="secondary"
				>
					Members and settings
					{own ? <TodoMark kinds={["guild-request"]} /> : null}
				</Button>
			</>
		) : (
			<GuildActions detail={detail} />
		);
	const contractsSlot = contracts ? (
		<SectionVisit section={viewer.rank ? "guild-contracts" : null}>
			{viewer.rank ? (
				<MyGuildContracts
					members={guild.memberCount}
					nowMs={nowMs}
					tag={guild.tag}
					week={contracts}
				/>
			) : (
				<GuildContractsLive
					members={guild.memberCount}
					nowMs={nowMs}
					own={false}
					tag={guild.tag}
					week={withoutViewer(contracts)}
				/>
			)}
		</SectionVisit>
	) : null;
	return (
		<HqView
			contractsSlot={contractsSlot}
			headerActions={header}
			hq={hq}
			links={links}
			membersSlot={
				own ? (
					<>
						<GuildEvents
							initial={events}
							plans={guildCan(viewer.rank, "events")}
						/>
						<GuildGiveaways initial={giveaways} />
						<GuildPool initial={pool} />
						<GuildTradePosts initial={tradePosts} />
					</>
				) : null
			}
			postsSlot={
				posts ? (
					<SectionVisit section={viewer.rank ? "guild-posts" : null}>
						{/* The members and the log are below the posts. */}
						<MoreByButton>
							<GuildPosts initial={posts} tag={guild.tag} />
						</MoreByButton>
					</SectionVisit>
				) : null
			}
		/>
	);
}
