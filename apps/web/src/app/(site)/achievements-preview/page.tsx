import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AchievementsPreview } from "./preview";

export const metadata: Metadata = {
	robots: { follow: false, index: false },
	title: "Achievements preview",
};

/** Development only: the achievements with sample players. */
export default function AchievementsPreviewPage() {
	if (process.env.NODE_ENV === "production") {
		notFound();
	}
	return <AchievementsPreview />;
}
