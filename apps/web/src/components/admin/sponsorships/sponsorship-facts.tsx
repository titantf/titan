"use client";

// What there is to know about a creator video, on its card and its page.
import type { SponsorshipDetail } from "@hype/contracts/admin-sponsorships";
import { Skeleton } from "@hype/ui/components/skeleton";
import dynamic from "next/dynamic";
import type { ReactNode } from "react";

import { Fact } from "@/components/admin/kit/fact";
import { CurrencyAmount } from "@/components/core/currency-amount";
import { RelativeTime } from "@/components/site/relative-time";

import { periodText } from "./sponsorship-text";

const SourceVideo = dynamic(
	() =>
		import("@/components/workshop/studio/source-video").then(
			(m) => m.SourceVideo
		),
	{ loading: () => <Skeleton className="aspect-video rounded-xl" /> }
);

/** The video in YouTube's player; any other link is among the facts only. */
export function SponsorshipVideo({ link }: { link: string }) {
	return (
		<div className="max-w-xl empty:hidden">
			<SourceVideo link={link} />
		</div>
	);
}

export function SponsorshipFacts({
	children,
	sponsorship: s,
}: {
	/** More facts, for who may see them. */
	children?: ReactNode;
	sponsorship: SponsorshipDetail;
}) {
	return (
		<dl className="grid gap-3 text-sm">
			<Fact label="Server">
				{s.server || <span className="text-muted-foreground">Not set</span>}
			</Fact>
			<Fact label="Amount">
				{s.rewardGems === null ? (
					"Not paid"
				) : (
					<CurrencyAmount amount={s.rewardGems} currency="gems" />
				)}
			</Fact>
			<Fact label="Period">{periodText(s.period)}</Fact>
			<Fact label="Video">
				<a
					className="text-primary underline-offset-4 hover:underline"
					href={s.link}
					rel="noopener noreferrer"
					target="_blank"
				>
					{s.link}
				</a>
			</Fact>
			<Fact label="YouTube channel">
				{s.youtubeHandle ? `@${s.youtubeHandle}` : "Not given"}
			</Fact>
			<Fact label="Description" long>
				{s.description || <span className="text-muted-foreground">None</span>}
			</Fact>
			<Fact label="Requested">
				<RelativeTime date={s.createdAt} withTitle />
				{s.addedBy ? ` · added by ${s.addedBy.name}` : " · by the sponsor"}
			</Fact>
			{children}
		</dl>
	);
}
