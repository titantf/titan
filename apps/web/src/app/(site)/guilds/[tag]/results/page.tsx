import type { GuildContractLastWeek } from "@hype/contracts/guild-contracts";
import type { GuildDetail } from "@hype/contracts/guilds";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";

import { ResultsView } from "@/components/guilds-hq/results/results-view";
import { RootAccessBar } from "@/components/site/root-access-bar";
import { SectionVisit } from "@/components/site/section-visit";
import { apiGetForPage } from "@/lib/api";
import { NOINDEX, pageMetadata } from "@/lib/seo";
import { guildResultsSeo } from "@/lib/seo-guild";

/** Same shape the API accepts (2 to 5 letters or digits, any case). */
const TAG_RE = /^[A-Za-z0-9]{2,5}$/;

interface Props {
	params: Promise<{ tag: string }>;
}

const guildPath = (tag: string) =>
	`/api/guilds/${encodeURIComponent(tag.toUpperCase())}`;

/** Request-cached so generateMetadata and the page share one API call. */
const load = cache(async (tag: string) => {
	if (!TAG_RE.test(tag)) {
		notFound();
	}
	return await apiGetForPage<GuildDetail>(guildPath(tag));
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const detail = await load((await params).tag);
	return {
		...pageMetadata({
			...guildResultsSeo(detail),
			image: null,
			path: `/guilds/${encodeURIComponent(detail.guild.tag)}/results`,
		}),
		...NOINDEX,
	};
}

/**
 * /guilds/[tag]/results: the week that ended, for the guild's own members
 * and root (anyone else gets the not-found page, as the API answers 403): the guild's
 * place and score, the contract medals, the best member and the final bars.
 */
export default async function GuildResultsPage({ params }: Props) {
	const detail = await load((await params).tag);
	const { guild, viewer } = detail;
	if (!(viewer.rank || viewer.staff.manage)) {
		notFound();
	}
	const results = await apiGetForPage<GuildContractLastWeek>(
		`${guildPath(guild.tag)}/contracts/last-week`
	);
	const hq = `/guilds/${encodeURIComponent(guild.tag)}`;
	return (
		<SectionVisit section="guilds">
			<ResultsView
				flag={{
					color: guild.color,
					emblem: guild.emblem,
					guildXp: guild.guildXp,
					id: guild.id,
					name: guild.name,
					pattern: guild.pattern,
					tag: guild.tag,
				}}
				links={{
					board: "/guilds",
					foreign: !viewer.rank,
					hq,
					manage: `${hq}/manage`,
					results: `${hq}/results`,
				}}
				members={guild.memberCount}
				notice={
					!viewer.rank && guild.owner ? (
						<RootAccessBar owner={guild.owner} readOnly />
					) : null
				}
				results={results}
				viewerId={viewer.rank ? viewer.userId : null}
			/>
		</SectionVisit>
	);
}
