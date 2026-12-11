// Legacy: battlepass.php?campaign=<url> (level reward track + my level/swords).
import type { Metadata } from "next";
import Image from "next/image";
import { notFound } from "next/navigation";

import { BattlepassTrack } from "@/components/progression/battlepass";
import { formatLongDate } from "@/components/progression/format";
import type { BattlepassDetail } from "@/components/progression/types";
import { BackLink } from "@/components/site/back-link";
import { PageContainer } from "@/components/site/page-header";
import { apiGetOrNull } from "@/lib/api";
import { searchQueryOf } from "@/lib/search-query";

const SLUG = /^[A-Za-z0-9-_]{1,64}$/u;

async function load(slug: string) {
	if (!SLUG.test(slug)) {
		return null;
	}
	return await apiGetOrNull<BattlepassDetail>(
		`/api/progression/battlepass/${encodeURIComponent(slug)}`
	);
}

export async function generateMetadata({
	params,
}: PageProps<"/battlepass/[slug]">): Promise<Metadata> {
	const detail = await load((await params).slug);
	return {
		description: "Look through the rewards from different battle passes.",
		title: detail ? `${detail.campaign.name} · Battle Pass` : "Battle Pass",
	};
}

export default async function BattlepassCampaignPage({
	params,
	searchParams,
}: PageProps<"/battlepass/[slug]">) {
	const [detail, search] = await Promise.all([
		params.then(({ slug }) => load(slug)),
		searchParams,
	]);
	if (!detail) {
		notFound();
	}
	const { campaign } = detail;
	return (
		<PageContainer>
			<BackLink className="mb-3" href="/battlepass">
				All battle passes
			</BackLink>
			<div className="bg-muted relative mb-4 h-48 overflow-hidden rounded-xl border md:h-64">
				{campaign.banner ? (
					<Image
						alt=""
						className="object-cover"
						fill
						priority
						sizes="(max-width: 1152px) 100vw, 1152px"
						src={campaign.banner}
						unoptimized
					/>
				) : null}
				<div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent" />
				<div className="absolute inset-x-0 bottom-0 p-5 text-white">
					<h1 className="text-2xl font-semibold tracking-tight md:text-4xl">
						{campaign.name}
					</h1>
					<p className="text-sm text-white/70">
						{formatLongDate(campaign.startsAt)} to{" "}
						{formatLongDate(campaign.endsAt)}
					</p>
				</div>
			</div>
			<BattlepassTrack detail={detail} query={searchQueryOf(search)} />
		</PageContainer>
	);
}
