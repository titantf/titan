"use client";

import dynamic from "next/dynamic";
import { type ReactNode, useState } from "react";
import { PageContainer } from "@/components/site/page-header";
import { type GuildLinks, GuildsNav } from "../guilds-nav";
import { guildVars } from "../parts";
import { ContractRuleTiles, RuleTiles } from "../rules-drawn/rule-tiles";
import type { GuildHq, HqActions } from "../types";
import { HqHero } from "./hq-hero";
import { HqPanels } from "./hq-panels";

/* Only a guild with a running week draws it, so it is a chunk of its own. */
const ContractsSection = dynamic(() =>
	import("./contracts-section").then((m) => m.ContractsSection)
);

/**
 * The guild's own page: the banner and the week at the top, then the
 * shared contracts, the members' week, the rival, the trophies, the level
 * and the log. It only draws `hq`, and only the parts it has: until the
 * guild weekly system sends them, a guild is its banner, its all time
 * numbers, its picked contracts, its members and who joined.
 * Buttons that change the week call back through `actions` and are not
 * drawn without it.
 */
export function HqView({
	actions,
	contractsSlot,
	headerActions,
	hq,
	links,
	membersSlot,
	postsSlot,
}: {
	/** Picking and pinning contracts; absent, the HQ is read only. */
	actions?: HqActions;
	/** The guild's picked contracts (members), drawn under the banner. */
	contractsSlot?: ReactNode;
	/** Join, leave and staff buttons of the guild core, next to the tabs. */
	headerActions?: ReactNode;
	hq: GuildHq;
	links: GuildLinks;
	/** What only members find here, above the posts: events and giveaways. */
	membersSlot?: ReactNode;
	/** The guild's posts, drawn above the panels. */
	postsSlot?: ReactNode;
}) {
	const [pickOpen, setPickOpen] = useState(false);
	const nowMs = new Date(hq.now).getTime();
	const { contracts, guild, week } = hq;
	return (
		<PageContainer className="space-y-8">
			<div className="flex flex-wrap items-end justify-between gap-3">
				{/* "Your guild" is lit only on the viewer's own guild. */}
				<div className="min-w-0 grow basis-full sm:basis-0">
					<GuildsNav
						className="mb-0"
						current={hq.viewer ? "hq" : null}
						links={links}
					/>
				</div>
				{headerActions}
			</div>
			<div className="space-y-8" style={guildVars(guild.color)}>
				<HqHero hq={hq} nowMs={nowMs} />
				{contractsSlot}
				{contracts && week ? (
					<ContractsSection
						actions={actions}
						contracts={contracts}
						hq={hq}
						nowMs={nowMs}
						pickOpen={pickOpen}
						setPickOpen={setPickOpen}
						week={week}
					/>
				) : null}
				{membersSlot}
				{postsSlot}
				<HqPanels
					actions={actions}
					hq={hq}
					logHref={links.log}
					manageHref={links.manage}
					nowMs={nowMs}
					onOpenPick={() => setPickOpen(true)}
				/>
				{/* The contract rules hold today; the others once the week runs. */}
				{week ? (
					<RuleTiles
						flag={guild}
						nowMs={nowMs}
						rival={hq.rival?.guild ?? null}
					/>
				) : (
					<ContractRuleTiles nowMs={nowMs} />
				)}
			</div>
		</PageContainer>
	);
}
