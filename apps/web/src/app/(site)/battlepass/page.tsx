// Legacy: battlepass.php (campaign list).
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";

import { formatLongDate } from "@/components/progression/format";
import type { CampaignSummary } from "@/components/progression/types";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { apiGet } from "@/lib/api";

export const metadata: Metadata = {
	description: "Look through the rewards from different battle passes.",
	title: "Battle Pass",
};

export default async function BattlePassPage() {
	const { items } = await apiGet<{ items: CampaignSummary[] }>(
		"/api/progression/battlepass"
	);
	return (
		<PageContainer className="max-w-4xl">
			<PageHeader
				description="Look through the rewards from different battle passes."
				title="Battle Pass"
			/>
			{items.length === 0 ? (
				<Empty className="border border-dashed">
					<EmptyHeader>
						<EmptyTitle>No battle passes yet</EmptyTitle>
						<EmptyDescription>Campaigns will show up here.</EmptyDescription>
					</EmptyHeader>
				</Empty>
			) : (
				<div className="grid gap-3">
					{items.map((c, index) => (
						<Link
							className="group bg-muted relative block h-36 overflow-hidden rounded-xl border"
							href={`/battlepass/${c.slug}`}
							key={c.id}
						>
							{c.banner ? (
								<Image
									alt=""
									className="object-cover opacity-80 transition-opacity group-hover:opacity-100"
									fill
									// The first banner is usually the LCP element.
									preload={index === 0}
									sizes="(max-width: 896px) 100vw, 896px"
									src={c.banner}
									unoptimized
								/>
							) : null}
							<div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/30 to-transparent" />
							<div className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-3 p-4 text-white">
								<div>
									<h2 className="text-lg font-semibold tracking-tight">
										{c.name}
									</h2>
									<p className="text-xs text-white/70">
										{formatLongDate(c.startsAt)} to {formatLongDate(c.endsAt)}
									</p>
								</div>
								<span className="rounded-full border border-white/30 px-2 py-0.5 text-xs">
									{c.ended ? "Ended" : "Active"}
								</span>
							</div>
						</Link>
					))}
				</div>
			)}
		</PageContainer>
	);
}
