"use client";

import type { GuildContractWeek } from "@hype/contracts/guild-contracts";
import type { GuildRivalTrophies } from "@hype/contracts/guild-rivals";
import type { GuildActivity } from "@hype/contracts/guild-social";
import type { GuildDetail } from "@hype/contracts/guilds";
import { Button } from "@hype/ui/components/button";
import { MessagesSquareIcon } from "lucide-react";
import type { Route } from "next";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useMemo } from "react";

import { TodoMark } from "@/components/site/section-count";
import { SectionVisit } from "@/components/site/section-visit";
import { MoreByButton } from "@/components/updates/more-by-button";

import type { GuildLinks } from "../guilds-nav";
import { HqView } from "../hq/hq-view";
import { activityFrom } from "./activity-from";
import { GuildPosts, type GuildPostsPage } from "./guild-posts";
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
	nowMs,
	posts = null,
	rivalTrophies = null,
}: {
	/** The newest lines of the guild log; null when it was not read. */
	activity?: GuildActivity | null;
	/** Guilds on the board, for "#3 of 24"; null when it was not read. */
	boardTotal?: number | null;
	/** This week's picked contracts; null for a viewer who may not read them. */
	contracts?: GuildContractWeek | null;
	detail: GuildDetail;
	nowMs: number;
	/** The newest guild posts; null when they were not read. */
	posts?: GuildPostsPage | null;
	/** This week's rival and the shelf; null for a viewer who may not read them. */
	rivalTrophies?: GuildRivalTrophies | null;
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
