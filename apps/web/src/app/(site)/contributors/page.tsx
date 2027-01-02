import { CONTRIBUTORS } from "@hype/contracts/contributors";
import type { ContributorPlayers } from "@hype/contracts/social";
import type { Metadata } from "next";
import Link from "next/link";

import {
	ContributorRow,
	MakerList,
	OutLink,
} from "@/components/contributors/contributor-rows";
import { breadcrumbList, JsonLd } from "@/components/seo/json-ld";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { apiGetPublicOrNull } from "@/lib/api";
import { pageMetadata } from "@/lib/seo";

const REPO = "https://github.com/titantf";

export const metadata: Metadata = pageMetadata({
	description:
		"The players and makers whose work is on titan.tf: weapon balance, maps, translations, bug reports and ideas, each with a link to the work.",
	path: "/contributors",
	title: "Contributors",
});

const HEADING = "font-bold font-display text-xl";

export default async function ContributorsPage() {
	const linked = await apiGetPublicOrNull<ContributorPlayers>(
		"/api/social/contributors"
	);
	return (
		<PageContainer className="max-w-5xl">
			<JsonLd
				data={breadcrumbList([{ name: "Contributors", path: "/contributors" }])}
			/>
			<PageHeader
				description="Thank you to everybody who made Titan better. Each line links to the work."
				title="Contributors"
			/>
			<p className="mb-6 max-w-prose text-muted-foreground text-sm">
				Is your work here? Link your GitHub account in{" "}
				<Link
					className="text-foreground underline underline-offset-4"
					href="/settings/connections"
				>
					Settings &gt; Connections
				</Link>{" "}
				and turn on &quot;Show on profile&quot; to get your contributor level
				and medals.
			</p>
			<div className="divide-y divide-border border-border border-y">
				{CONTRIBUTORS.map((person) => (
					<ContributorRow
						key={person.id}
						person={person}
						player={linked?.players[person.id]}
					/>
				))}
			</div>
			<section aria-labelledby="makers" className="mt-12 space-y-4">
				<h2 className={HEADING} id="makers">
					Art, maps and sounds
				</h2>
				<MakerList />
				<p className="text-muted-foreground text-sm">
					More credits:{" "}
					<OutLink href={`${REPO}/Freak-Fortress/blob/main/CREDITS.md`}>
						Freak Fortress
					</OutLink>
					,{" "}
					<OutLink
						href={`${REPO}/titan/blob/main/docs/game/SLENDER.md#credits`}
					>
						Slender Fortress
					</OutLink>
					,{" "}
					<OutLink href={`${REPO}/titan/blob/main/docs/game/VENDOR.md`}>
						server plugins
					</OutLink>{" "}
					and{" "}
					<OutLink href={`${REPO}/titan/blob/main/apps/web/ART-CREDITS.md`}>
						pictures on this site
					</OutLink>
					.
				</p>
			</section>
			<section aria-labelledby="missing" className="mt-12 space-y-2">
				<h2 className={HEADING} id="missing">
					Is somebody missing?
				</h2>
				<p className="max-w-prose text-muted-foreground text-sm">
					<OutLink href={`${REPO}/titan/issues/new/choose`}>
						Open an issue
					</OutLink>{" "}
					with a link to the work. That also goes for a wrong name, or if you do
					not want to be listed.
				</p>
			</section>
		</PageContainer>
	);
}
