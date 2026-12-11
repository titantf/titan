import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { BadgesPreviewBoard } from "./badges-preview-board";

export const metadata: Metadata = {
	robots: { follow: false, index: false },
	title: "Level badges preview",
};

/**
 * Dev only: every career and season level badge, at every size and in
 * context, from static data. Used for screenshots. Production answers 404.
 */
export default function BadgesPreviewPage() {
	if (process.env.NODE_ENV === "production") {
		notFound();
	}
	return <BadgesPreviewBoard />;
}
