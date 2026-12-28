import { isDesignerKindId } from "@hype/contracts/workshop-designer";
import type { Metadata } from "next";
import Link from "next/link";
import { BackLink } from "@/components/site/back-link";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { ItemDesigner } from "@/components/workshop/designer/designer";
import { pageMetadata } from "@/lib/seo";

export const metadata: Metadata = pageMetadata({
	description:
		"Make a Titan name tag, title, paint, sound, trail, emote or badge, see and hear it as the game will, then download it or submit it to the workshop.",
	path: "/workshop/designer",
	title: "Item Designer",
});

/** Anyone may design and download; submitting needs a sign-in (the last step says so). */
export default async function ItemDesignerPage({
	searchParams,
}: {
	/** `?kind=title` opens the designer on that kind. */
	searchParams: Promise<{ kind?: string | string[] }>;
}) {
	const { kind } = await searchParams;
	return (
		<PageContainer className="max-w-7xl">
			<BackLink href="/workshop">Workshop</BackLink>
			<PageHeader
				description="Make a name tag, a title, a paint, a sound, a trail, an emote or a badge. You see and hear it the way the game will show it, then download it or submit it to the workshop."
				title="Item Designer"
			/>
			<ItemDesigner initialKind={isDesignerKindId(kind) ? kind : undefined} />
			<p className="pt-6 text-muted-foreground text-sm">
				AFK sprites are made in the studio of the submission form, and weapons
				need files made with Valve's tools. Submit those with the{" "}
				<Link
					className="font-medium text-foreground underline underline-offset-4"
					href="/workshop/new#submit-form"
				>
					normal form
				</Link>
				.
			</p>
		</PageContainer>
	);
}
