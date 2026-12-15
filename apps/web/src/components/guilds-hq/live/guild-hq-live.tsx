"use client";

import type { GuildContractWeek } from "@hype/contracts/guild-contracts";
import type { GuildDetail } from "@hype/contracts/guilds";
import { Button } from "@hype/ui/components/button";
import type { Route } from "next";
import Link from "next/link";
import { useMemo } from "react";
import { GuildActions } from "@/components/guilds/guild-actions";

import type { GuildLinks } from "../guilds-nav";
import { HqView } from "../hq/hq-view";
import { GuildContractsLive } from "./guild-contracts-live";
import { hqFromDetail } from "./hq-from-detail";

const guildHref = (tag: string) => `/guilds/${encodeURIComponent(tag)}`;

/**
 * /guilds/[tag]: the guild HQ for a real guild. The guild, its owner, its
 * members and the viewer come from the API; members also get the week's
 * picked guild contracts (pick and pin for officers and the owner) and the
 * link to last week's results. The week's challenges, points,
 * rival, trophies and log are absent until the guild weekly system sends
 * them, so the page draws none of them. `nowMs` comes from the server so
 * both renders match.
 */
export function GuildHqLive({
	contracts = null,
	detail,
	nowMs,
}: {
	/** This week's picked contracts; null for a viewer who is not a member. */
	contracts?: GuildContractWeek | null;
	detail: GuildDetail;
	nowMs: number;
}) {
	const { guild, viewer } = detail;
	const hq = useMemo(() => hqFromDetail(detail, {}, nowMs), [detail, nowMs]);
	const links: GuildLinks = {
		board: "/guilds",
		hq: viewer.guildTag ? guildHref(viewer.guildTag) : null,
		manage: `${guildHref(guild.tag)}/manage`,
		// Last week's results of the viewer's own guild (members only).
		results: viewer.guildTag ? `${guildHref(viewer.guildTag)}/results` : null,
	};
	// Members go to the manage page (members, invites, leave); everyone else
	// gets the core's join, sign-in and staff buttons here.
	const header = viewer.rank ? (
		<Button
			nativeButton={false}
			render={<Link href={links.manage as Route} />}
			size="sm"
			variant="outline"
		>
			Members and settings
		</Button>
	) : (
		<GuildActions detail={detail} />
	);
	const contractsSlot =
		viewer.rank && contracts ? (
			<GuildContractsLive
				members={guild.memberCount}
				nowMs={nowMs}
				resultsHref={`${guildHref(guild.tag)}/results`}
				tag={guild.tag}
				week={contracts}
			/>
		) : null;
	return (
		<HqView
			contractsSlot={contractsSlot}
			headerActions={header}
			hq={hq}
			links={links}
		/>
	);
}
