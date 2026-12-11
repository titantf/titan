import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { FlairPreviewBoard } from "./flair-preview-board";

export const metadata: Metadata = {
	robots: { follow: false, index: false },
	title: "Flair preview",
};

/**
 * Dev only: every flair item on sample players, sample list rows, a sample
 * profile header and the Settings section, from static data (no API call).
 * Used for screenshots and design review. Production answers 404.
 */
export default function FlairPreviewPage() {
	if (process.env.NODE_ENV === "production") {
		notFound();
	}
	return <FlairPreviewBoard />;
}
