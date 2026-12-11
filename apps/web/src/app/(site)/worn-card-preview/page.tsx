// Design preview of the profile's "Worn in game" card with SAMPLE looks.
// Needs TF2_ASSETS_DIR (the converted models). Development only: 404 in
// production.

import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageContainer } from "@/components/site/page-header";
import { sampleLook } from "@/components/worn-look/sample-looks";
import type { WornCardLook } from "@/components/worn-look/worn-in-game-card";
import { WornInGameCard } from "@/components/worn-look/worn-in-game-card";

export const metadata: Metadata = {
	robots: { follow: false, index: false },
	title: "Worn in game preview",
};

const HOUR = 3_600_000;

export default function WornCardPreview() {
	if (process.env.NODE_ENV === "production") {
		notFound();
	}
	const now = Date.now();
	const ago = (hours: number) => new Date(now - hours * HOUR).toISOString();
	const looks: WornCardLook[] = [
		{
			items: ["The Team Captain", "Summer Shades"],
			models: sampleLook("soldier", "red", true, 13),
			seenAt: ago(2),
			tfClass: "soldier",
		},
		{
			items: ["The Team Captain", "Summer Shades"],
			models: sampleLook("heavy", "blu"),
			seenAt: ago(26),
			tfClass: "heavy",
		},
		{
			items: ["The Team Captain", "The All-Father"],
			models: sampleLook("medic", "red"),
			seenAt: ago(190),
			tfClass: "medic",
		},
	];
	return (
		<PageContainer className="max-w-5xl space-y-4">
			<h1 className="font-bold font-display text-2xl">Worn in game card</h1>
			<div className="w-full max-w-80" data-shot="card">
				<WornInGameCard first="soldier" looks={looks} />
			</div>
		</PageContainer>
	);
}
