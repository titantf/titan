import type { Metadata, Route } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { SampleState } from "@/components/name-tags/sample-name-tags";
import { SAMPLE_STATES } from "@/components/name-tags/sample-name-tags";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { SignInRequired } from "@/components/site/sign-in-required";

import { NameTagLiveBoard, NameTagSampleBoard } from "./name-tag-preview-board";

export const metadata: Metadata = {
	robots: { follow: false, index: false },
	title: "Name tag slot preview",
};

const NOTE: Record<SampleState, string> = {
	both: "A tag before and a tag after the name.",
	empty: "Tags owned, none worn.",
	live: "The real loadout page on seeded data. No API here, so Save fails.",
	long: "A long name and a long tag: the rule that leaves tags out.",
	"no-tags": "The player owns no name tag.",
	"save-fails": "Saving always fails.",
	"signed-out": "A visitor.",
	today: "Today's data: one slot. A starred tag prints after the name.",
};

/**
 * Dev only: the loadout's name card with the new "Tag after name" slot, on
 * sample data (no API call). `?state=` switches the sample. Production
 * answers 404.
 */
export default async function NameTagSlotPreviewPage({
	searchParams,
}: {
	searchParams: Promise<{ state?: string }>;
}) {
	if (process.env.NODE_ENV === "production") {
		notFound();
	}
	const { state } = await searchParams;
	const picked = SAMPLE_STATES.find((s) => s === state) ?? "both";
	let body = <NameTagSampleBoard key={picked} state={picked} />;
	if (picked === "signed-out") {
		body = (
			<SignInRequired
				callbackURL="/loadout"
				description="Sign in to manage your look and your loadouts."
			/>
		);
	} else if (picked === "live") {
		body = <NameTagLiveBoard />;
	}
	return (
		<PageContainer>
			<PageHeader
				description={`Dev only, sample data. ${NOTE[picked]}`}
				title="Loadout"
			/>
			<nav
				aria-label="Sample states"
				className="mb-4 flex flex-wrap gap-x-3 gap-y-1 text-xs"
			>
				{SAMPLE_STATES.map((s) => (
					<Link
						aria-current={s === picked ? "page" : undefined}
						className="text-muted-foreground underline-offset-4 hover:underline aria-[current]:font-medium aria-[current]:text-foreground"
						href={`/name-tag-slot-preview?state=${s}` as Route}
						key={s}
						prefetch={false}
					>
						{s}
					</Link>
				))}
			</nav>
			{body}
		</PageContainer>
	);
}
