"use client";

import type { MemberCardResponse } from "@hype/contracts/member-card";
import { padMemberNumber } from "@hype/contracts/member-card-limits";
import dynamic from "next/dynamic";
import { useState } from "react";

import { preloadChunk, useOpenedOnce } from "@/components/core/lazy-dialog";
import { isNumbered, type NumberedCard } from "./numbered";
import "@/member-card.css";

// The card opens on a tap, so the dialog (card, tilt, share) is its own chunk,
// loaded the first time it opens: the profile's first load stays as it was.
const loadDialog = () => import("./member-card-dialog");
const MemberCardDialog = dynamic(
	() => loadDialog().then((m) => m.MemberCardDialog),
	{ ssr: false }
);
const preloadDialog = preloadChunk(loadDialog);

/**
 * "#042" with a swatch of the card's metal, in the profile's details line.
 * Opens the player's Titan 3 card.
 */
export function MemberCardChip({
	card,
	own,
}: {
	card: NumberedCard;
	own: boolean;
}) {
	const [open, setOpen] = useState(false);
	const mounted = useOpenedOnce(open);
	const label = `#${padMemberNumber(card.number)}`;
	return (
		<>
			<button
				aria-haspopup="dialog"
				className="-mx-2 inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 font-medium text-foreground text-xs tabular-nums outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
				onClick={() => setOpen(true)}
				onFocus={preloadDialog}
				onPointerEnter={preloadDialog}
				title="Titan 3 player card"
				type="button"
			>
				<span
					aria-hidden="true"
					className="mc-swatch"
					data-finish={card.finish}
				/>
				<span className="sr-only">Titan 3 player card </span>
				{label}
			</button>
			{mounted ? (
				<MemberCardDialog
					card={card}
					onOpenChange={setOpen}
					open={open}
					own={own}
				/>
			) : null}
		</>
	);
}

/**
 * A player with no Titan 3 activity since the launch: no number and no card
 * yet. Their next sign-in or game on a Titan server gives them the next one.
 */
export function MemberCardPending({ own }: { own: boolean }) {
	return (
		<span
			className="inline-flex items-center gap-1.5 py-0.5 font-medium text-muted-foreground text-xs"
			title={
				own
					? "Your Titan 3 number comes with your next sign-in or game on a Titan server"
					: "No Titan 3 number yet: it comes with their next sign-in or game on a Titan server"
			}
		>
			<span
				aria-hidden="true"
				className="mc-swatch opacity-40"
				data-finish="steel"
			/>
			Titan 3: not numbered yet
		</span>
	);
}

/** The profile's Titan 3 badge: the card chip, or "not numbered yet". */
export function MemberCardBadge({
	card,
	own,
}: {
	card: MemberCardResponse | null | undefined;
	own: boolean;
}) {
	if (isNumbered(card)) {
		return <MemberCardChip card={card} own={own} />;
	}
	return card ? <MemberCardPending own={own} /> : null;
}
