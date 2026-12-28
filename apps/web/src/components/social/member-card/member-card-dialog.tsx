"use client";

import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogTitle,
} from "@hype/ui/components/dialog";

import {
	CopyCheckIcon,
	useCopied,
} from "@/components/core/micro/copy-check-icon";
import { XLogoIcon } from "@/components/site/brand-icons";
import { zonedFormat } from "@/lib/zone";
import { MemberCard } from "./member-card";
import type { NumberedCard } from "./numbered";

const count = new Intl.NumberFormat("en-US");
/** The viewer's day: the dialog only renders in the browser. */
const day = zonedFormat("en-GB", { dateStyle: "long" });

/**
 * The card held up over a blurred page: the card, "No. 42 of 1,234" (players
 * numbered so far), the date of the first Titan 3 activity (hidden on a
 * private profile), Share on X and Copy link. Its own chunk
 * (member-card-chip.tsx loads it on the first open).
 */
export function MemberCardDialog({
	card,
	own,
	open,
	onOpenChange,
}: {
	card: NumberedCard;
	/** The viewer's own card: the post says "I'm" instead of the name. */
	own: boolean;
	open: boolean;
	onOpenChange: (open: boolean) => void;
}) {
	const { copied, copy } = useCopied();
	const url = `${window.location.origin}/u/${card.steamId}`;
	const no = `No. ${count.format(card.number)}`;
	const text = own
		? `I'm Titan 3 player ${no} on titan.tf`
		: `${card.name} is Titan 3 player ${no} on titan.tf`;
	const share = `https://x.com/intent/post?${new URLSearchParams({ text, url })}`;
	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent className="gap-5 sm:max-w-lg">
				{/* The whole top of the dialog tilts the card, not just the card.
				    On a phone the card is smaller: the drawer is half the screen. */}
				<div
					className="-mx-4 -mt-4 px-6 pt-4 pb-1 md:px-10 md:pt-10 md:pb-2"
					data-bc-host=""
				>
					<MemberCard card={card} className="mx-auto max-w-56 md:max-w-none" />
				</div>
				<div className="space-y-1 text-center">
					<DialogDescription className="font-medium text-muted-foreground text-xs uppercase tracking-[0.18em]">
						Titan 3 player
					</DialogDescription>
					<DialogTitle className="font-bold font-display text-xl tabular-nums">
						{no} of {count.format(card.total)}
					</DialogTitle>
					{card.firstPlayedAt ? (
						<p className="text-muted-foreground text-sm">
							First played on {day.format(new Date(card.firstPlayedAt))}
						</p>
					) : null}
				</div>
				<DialogFooter className="max-md:flex-row max-md:*:flex-1 sm:justify-center">
					<Button
						nativeButton={false}
						render={
							<a href={share} rel="noopener noreferrer" target="_blank" />
						}
					>
						<XLogoIcon /> Share on X
					</Button>
					<Button onClick={() => copy(url)} variant="outline">
						<CopyCheckIcon copied={copied} />
						{copied ? "Copied" : "Copy link"}
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
