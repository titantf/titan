import type { Metadata } from "next";
import Link from "next/link";
import { BackLink } from "@/components/site/back-link";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { ItemDesigner } from "@/components/workshop/designer/designer";

export const metadata: Metadata = {
	description:
		"Make a Titan name tag, dye, chat line or sound, see and hear it as the game will, then download it or submit it to the workshop.",
	title: "Item Designer",
};

/** Anyone may design and download; submitting needs a sign-in (the last step says so). */
export default function ItemDesignerPage() {
	return (
		<PageContainer className="max-w-7xl">
			<BackLink href="/workshop">Workshop</BackLink>
			<PageHeader
				description="Make a name tag, a dye, a chat line or a sound. You see and hear it the way the game will show it, then download it or submit it to the workshop."
				title="Item Designer"
			/>
			<ItemDesigner />
			<p className="text-muted-foreground pt-6 text-sm">
				Sprays, trails and weapons need files made with Valve's tools. Submit
				those with the{" "}
				<Link
					className="text-foreground font-medium underline underline-offset-4"
					href="/workshop/new#submit-form"
				>
					normal form
				</Link>
				.
			</p>
		</PageContainer>
	);
}
