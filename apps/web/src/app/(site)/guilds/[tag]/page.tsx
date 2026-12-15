import type { GuildContractWeek } from "@hype/contracts/guild-contracts";
import type { GuildDetail } from "@hype/contracts/guilds";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";

import { GuildHqLive } from "@/components/guilds-hq/live/guild-hq-live";
import { apiGetForPage, apiGetOrNull } from "@/lib/api";

/** Same shape the API accepts (2 to 5 letters or digits, any case). */
const TAG_RE = /^[A-Za-z0-9]{2,5}$/;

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

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const { guild } = await load((await params).tag);
	return {
		description: guild.description || `[${guild.tag}] ${guild.name}`,
		title: `[${guild.tag}] ${guild.name}`,
	};
}

/**
 * /guilds/[tag]: the guild HQ (banner, the week, picked contracts, members,
 * level). Members, invites, ranks and settings are on /guilds/[tag]/manage.
 */
export default async function GuildPage({ params }: Props) {
	const detail = await load((await params).tag);
	// One clock for the server render and the browser (whole minutes).
	const nowMs = Math.floor(Date.now() / MINUTE_MS) * MINUTE_MS;
	// The week's picked contracts are for members only.
	const contracts = detail.viewer.rank
		? await apiGetOrNull<GuildContractWeek>(
				`/api/guilds/${encodeURIComponent(detail.guild.tag)}/contracts`
			)
		: null;
	return <GuildHqLive contracts={contracts} detail={detail} nowMs={nowMs} />;
}
