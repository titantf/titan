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
import { brandCardStill } from "@/components/items/brand-cards/spec";
import { ColouredText } from "@/components/name-tags/coloured-text";
import type {
	BattlepassDetail,
	CampaignSummary,
} from "@/components/progression/types";
import { seasonAt, seasonColor } from "@/components/seasons/season-look";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { apiGet, apiGetOrNull } from "@/lib/api";
import { artSources, artSrc } from "@/lib/art-src";
import { normalizeQuality, qualityColor } from "@/lib/items";

export const metadata: Metadata = {
	description: "Look through the rewards from different battle passes.",
	title: "Battle Passes",
};

/** The banner art's width (the poster draws it on about half its width). */
const BANNER_WIDTH = 1024;

/** A reward stub's picture, in CSS pixels. */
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
				<ul className="bpc-posters">
					{items.map((c, i) => (
						<li key={c.id}>
							<PassPoster campaign={c} detail={details[i] ?? null} now={now} />
						</li>
					))}
				</ul>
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
						<span className="bp-stub bpc-fan-stub" key={item.key}>
							{/* The site's item frame (item-frame.css), as itemFrame() sets it. */}
							<span
								className="bp-stub-art item-frame"
								data-quality={(
									normalizeQuality(item.quality) ?? "Common"
								).toLowerCase()}
								style={{ "--q": qualityColor(item.quality) } as CSSProperties}
							>
								{/* biome-ignore lint/performance/noImgElement: item renders come from the item CDN at arbitrary sizes. */}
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
							</span>
							<span className="bp-stub-name">
								<ColouredText text={item.name} />
							</span>
						</span>
					))}
				</span>
			) : null}
		</Link>
	);
}

/** A reward stub's picture: legacy art resized (lib/art-src), else as is. */
function stubArt(src: string) {
	return artSources(src, STUB_SIZE) ?? { src };
}
