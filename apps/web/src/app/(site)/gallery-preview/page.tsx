import type { Metadata, Route } from "next";
import { notFound } from "next/navigation";

import { GalleryPage } from "@/components/gallery/gallery-page";
import { sampleSet } from "@/components/gallery/sample-gallery";
import type { GallerySetId } from "@/components/gallery/types";

export const metadata: Metadata = {
	robots: { follow: false, index: false },
	title: "Gallery preview",
};

/** The picture files of the sample are served from ASSETS_DIR/gallery in dev. */
const BASE = "/assets/gallery";

/**
 * Dev only: the two picture walls that replace weare.titan.tf and
 * history.titan.tf, on a sample of the real pictures (see sample-gallery.ts).
 * `?set=history` shows the second wall, `?state=empty` a wall without
 * pictures, `?photo=<id>` opens one picture. Production answers 404.
 */
export default async function GalleryPreviewPage({
	searchParams,
}: {
	searchParams: Promise<{ photo?: string; set?: string; state?: string }>;
}) {
	if (process.env.NODE_ENV === "production") {
		notFound();
	}
	const { photo, set, state } = await searchParams;
	const id: GallerySetId = set === "history" ? "history" : "weare";
	const empty = state === "empty";
	const href = (to: GallerySetId) =>
		(to === "weare"
			? "/gallery-preview"
			: "/gallery-preview?set=history") as Route;
	return (
		<GalleryPage
			base={BASE}
			initialPhoto={photo}
			key={id}
			// One shuffle per hour, the same on the server and in the browser.
			seed={Math.floor(Date.now() / 3_600_000)}
			set={sampleSet(id, empty)}
			submitHref="https://discord.gg/VxPwYfXduh"
			tabs={[
				{
					current: id === "weare",
					href: href("weare"),
					title: "This is Titan",
					total: sampleSet("weare").total,
				},
				{
					current: id === "history",
					href: href("history"),
					title: "History",
					total: sampleSet("history").total,
				},
			]}
		/>
	);
}
