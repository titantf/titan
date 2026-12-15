"use client";

import { type ReactNode, useState } from "react";
import { PageContainer } from "@/components/site/page-header";
import { type GuildLinks, GuildsNav } from "../guilds-nav";
import { guildVars } from "../parts";
import { RuleTiles } from "../rules-drawn/rule-tiles";
import type { GuildHq, HqActions } from "../types";
import { ContractsSection } from "./contracts-section";
import { HqHero } from "./hq-hero";
import { HqPanels } from "./hq-panels";

/**
 * The guild's own page: the banner and the week at the top, then the
 * shared contracts, the members' week, the rival, the trophies, the level
 * and the log. It only draws `hq`, and only the parts it has: until the
 * guild weekly system sends them, a guild is its banner and its members.
 * Buttons that change the week call back through `actions` and are not
 * drawn without it.
 */
export function HqView({
	actions,
	contractsSlot,
	headerActions,
	hq,
	links,
}: {
	/** Picking and pinning contracts; absent, the HQ is read only. */
	actions?: HqActions;
	/** The guild's picked contracts (members), drawn under the banner. */
	contractsSlot?: ReactNode;
	/** Join, leave and staff buttons of the guild core, next to the tabs. */
	headerActions?: ReactNode;
	hq: GuildHq;
	links: GuildLinks;
}) {
	const [pickOpen, setPickOpen] = useState(false);
	const nowMs = new Date(hq.now).getTime();
	const { contracts, guild, week } = hq;
	return (
		<PageContainer className="space-y-8">
			<div className="flex flex-wrap items-end justify-between gap-3">
				{/* "Your guild" is lit only on the viewer's own guild. */}
				<div className="min-w-0 flex-1">
					<GuildsNav current={hq.viewer ? "hq" : null} links={links} />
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
				<HqPanels
					actions={actions}
					hq={hq}
					manageHref={links.manage}
					nowMs={nowMs}
					onOpenPick={() => setPickOpen(true)}
				/>
				{/* The rules of the week, drawn once the week runs. */}
				{week ? (
					<RuleTiles
						flag={guild}
						nowMs={nowMs}
						rival={hq.rival?.guild ?? null}
					/>
				) : null}
			</div>
		</PageContainer>
	);
}
