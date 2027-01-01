import {
	CARD_DESIGNER_APPLY_HREF,
	CARD_DESIGNER_DEADLINE_LABEL,
	cardDesignerApplicationsOpen,
} from "@hype/contracts/card-designers";
import { buttonVariants } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";
import Link from "next/link";

import { CardArt } from "@/components/site/card-art";

/**
 * The call for card designers (#897) on the cards and collection pages: draw
 * a card of the Series 7 deck and get your name on it. Gone after the last day
 * to send art.
 */
export function CardDesignerBanner({ className }: { className?: string }) {
	if (!cardDesignerApplicationsOpen(new Date())) {
		return null;
	}
	return (
		<section
			aria-labelledby="card-designer-banner-title"
			className={cn(
				"group flex flex-col gap-4 rounded-2xl bg-success/15 p-4 sm:flex-row sm:items-center sm:p-5",
				className
			)}
		>
			<CardArt
				className="hidden bg-background/40 sm:grid"
				size="sm"
				src="/art/tf2/paint-team-spirit.webp"
			/>
			<div className="min-w-0 flex-1 space-y-1">
				<h2
					className="font-display font-extrabold text-xl uppercase leading-tight"
					id="card-designer-banner-title"
				>
					Draw a titan.tf card
				</h2>
				<p className="text-sm">
					We're looking for artists to draw the Series 7 deck: 52 cards and two
					Jokers. Your name goes on the card you draw. Art is due by{" "}
					{CARD_DESIGNER_DEADLINE_LABEL}.
				</p>
			</div>
			<Link
				className={cn(buttonVariants(), "shrink-0 self-start sm:self-center")}
				href={CARD_DESIGNER_APPLY_HREF as Route}
			>
				Apply as a card designer
			</Link>
		</section>
	);
}
