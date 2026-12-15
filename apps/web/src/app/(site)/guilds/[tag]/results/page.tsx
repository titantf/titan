import type { GuildContractLastWeek } from "@hype/contracts/guild-contracts";
import type { GuildDetail } from "@hype/contracts/guilds";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";

import { LastWeekResults } from "@/components/guilds-hq/live/last-week-results";
import { apiGetForPage } from "@/lib/api";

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
	const { guild } = await load((await params).tag);
	return {
		robots: { follow: false, index: false },
		title: `Last week · [${guild.tag}] ${guild.name}`,
	};
}

/**
 * /guilds/[tag]/results: last week's guild contract results, for the guild's
 * own members (anyone else gets the not-found page, as the API answers 403).
 */
export default async function GuildResultsPage({ params }: Props) {
	const detail = await load((await params).tag);
	const { guild, viewer } = detail;
	if (!viewer.rank) {
		notFound();
	}
	const results = await apiGetForPage<GuildContractLastWeek>(
		`${guildPath(guild.tag)}/contracts/last-week`
	);
	const hq = `/guilds/${encodeURIComponent(guild.tag)}`;
	return (
		<LastWeekResults
			color={guild.color}
			hqHref={hq}
			links={{
				board: "/guilds",
				hq,
				manage: `${hq}/manage`,
				results: `${hq}/results`,
			}}
			members={guild.memberCount}
			name={guild.name}
			results={results}
		/>
	);
}
