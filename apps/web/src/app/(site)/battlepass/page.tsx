// Legacy: battlepass.php (campaign list).
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { ArrowRightIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import type { CSSProperties } from "react";

import {
	countRewards,
	passWhen,
	shortDate,
	topRewards,
} from "@/components/battlepass/campaign-look";
import { RewardCard } from "@/components/battlepass/reward-card";
import { brandCardStill } from "@/components/items/brand-cards/spec";
import { ColouredText } from "@/components/name-tags/coloured-text";
import type {
	BattlepassDetail,
	CampaignSummary,
} from "@/components/progression/types";
import { seasonAt, seasonColor } from "@/components/seasons/season-look";
import { breadcrumbList, JsonLd } from "@/components/seo/json-ld";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { NewHere, SectionVisit } from "@/components/site/section-visit";
import { apiGet, apiGetOrNull } from "@/lib/api";
import { artSources, artSrc } from "@/lib/art-src";
import { pageMetadata } from "@/lib/seo";

export const metadata: Metadata = pageMetadata({
	description:
		"Every battle pass Titan has run: when each ran, how many tiers and rewards it had and its top rewards. Open a pass to see its full reward track tier by tier.",
	path: "/battlepass",
	title: "Battle Passes",
});

/** The banner art's width (the poster draws it on about half its width). */
const BANNER_WIDTH = 1024;

/** A reward card's picture, in CSS pixels. */
const STUB_SIZE = 80;

/** Poster cards fetch each pass's track; more passes than this list plain. */
const POSTERS = 12;

export default async function BattlePassPage() {
	const { items } = await apiGet<{ items: CampaignSummary[] }>(
		"/api/progression/battlepass"
	);
	const details = await Promise.all(
		items
			.slice(0, POSTERS)
			.map((c) =>
				apiGetOrNull<BattlepassDetail>(
					`/api/progression/battlepass/${encodeURIComponent(c.slug)}`
				)
			)
	);
	const now = Date.now();
	return (
		<PageContainer className="max-w-5xl">
			<JsonLd
				data={breadcrumbList([{ name: "Battle Passes", path: "/battlepass" }])}
			/>
			<PageHeader
				description="Every battle pass titan.tf has run, tier by tier."
				title="Battle Passes"
			/>
			{items.length === 0 ? (
				<Empty>
					<EmptyHeader>
						<EmptyTitle>No battle passes yet</EmptyTitle>
						<EmptyDescription>Campaigns will show up here.</EmptyDescription>
					</EmptyHeader>
				</Empty>
			) : (
				<SectionVisit section="battlepass">
					<ul className="bpc-posters">
						{items.map((c, i) => (
							<li key={c.id}>
								<PassPoster
									campaign={c}
									detail={details[i] ?? null}
									now={now}
								/>
							</li>
						))}
					</ul>
				</SectionVisit>
			)}
		</PageContainer>
	);
}

function PassPoster({
	campaign,
	detail,
	now,
}: {
	campaign: CampaignSummary;
	detail: BattlepassDetail | null;
	now: number;
}) {
	const look = { startsAt: campaign.startsAt };
	const rewards = detail ? topRewards(detail.levels, 3) : [];
	const progress = detail?.progress ?? null;
	return (
		<Link
			className="bpc-poster"
			data-live={campaign.ended ? undefined : ""}
			href={`/battlepass/${campaign.slug}`}
			style={
				{
					"--season-at": `${seasonAt(look)}%`,
					"--season-color": seasonColor(look),
				} as CSSProperties
			}
		>
			{campaign.banner ? (
				<span
					aria-hidden="true"
					className="bpc-poster-art"
					style={{
						backgroundImage: `url("${artSrc(campaign.banner, BANNER_WIDTH) ?? campaign.banner}")`,
					}}
				/>
			) : (
				<span aria-hidden="true" className="bpc-poster-art bpc-paint" />
			)}
			<span aria-hidden="true" className="bp-hero-grid" />
			<span className="bpc-poster-body">
				<span className="bpc-poster-kicker">
					{shortDate(campaign.startsAt)} to {shortDate(campaign.endsAt)}
				</span>
				<span className="bpc-poster-name">
					<span className="bp-title-paint bpc-paint">{campaign.name}</span>
				</span>
				<span className="bpc-poster-chips">
					<NewHere id={campaign.id} />
					<span className="bp-chip">{passWhen(campaign, now)}</span>
					{detail ? (
						<span className="bp-chip">
							{detail.maxLevel} tiers, {countRewards(detail.levels)} rewards
						</span>
					) : null}
					{progress ? (
						<span className="bp-chip bpc-chip-you">
							You reached tier {Math.min(progress.level, detail?.maxLevel ?? 0)}
						</span>
					) : null}
				</span>
				<span className="bpc-poster-go">
					See every tier
					<ArrowRightIcon aria-hidden="true" />
				</span>
			</span>
			{rewards.length > 0 ? (
				<span aria-hidden="true" className="bpc-fan">
					{rewards.map((item) => (
						<RewardCard
							art={
								// biome-ignore lint/performance/noImgElement: item renders come from the item CDN at arbitrary sizes.
								<img
									alt=""
									className="bp-art-img"
									decoding="async"
									height={80}
									loading="lazy"
									{...stubArt(
										brandCardStill(item.image, item.name) ?? item.image
									)}
									width={80}
								/>
							}
							className="bpc-fan-stub"
							key={item.key}
							name={<ColouredText text={item.name} />}
							quality={item.quality}
						/>
					))}
				</span>
			) : null}
		</Link>
	);
}

/** A reward card's picture: legacy art resized (lib/art-src), else as is. */
function stubArt(src: string) {
	return artSources(src, STUB_SIZE) ?? { src };
}
