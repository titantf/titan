"use client";

import { cn } from "@hype/ui/lib/utils";
import { ChevronsUpDownIcon } from "lucide-react";
import dynamic from "next/dynamic";
import { type ReactNode, useEffect, useRef, useState } from "react";

import { useOpenedOnce } from "@/components/core/lazy-dialog";

import { BAR_LOOK, BarRow } from "./campaign-bar";
import type { ListProps } from "./campaign-list";
import { type Campaign, laneOf } from "./campaign-model";

/* A chunk of its own, loaded when the list first opens. */
const CampaignDrawer = dynamic(
	() => import("./campaign-drawer").then((m) => m.CampaignDrawer),
	{ ssr: false }
);

/**
 * The phone's way to another campaign (titan#4589): once the strip of cards
 * has scrolled away, one bar at the top of the screen with the campaign in view
 * and how far it is. A tap opens the list in the bottom drawer. The bar lies
 * over the page and takes no room of its own.
 */
export function CampaignSwitch({
	campaign,
	list,
	nothing,
	shown,
}: {
	/** The one in view, null when none is listed. */
	campaign: Campaign | null;
	list: ListProps;
	/** Shown in place of an empty list. */
	nothing: ReactNode;
	/** The strip has scrolled away. */
	shown: boolean;
}) {
	const [open, setOpen] = useState(false);
	const mounted = useOpenedOnce(open);
	const { onSelect } = list;

	// The page does not scroll while the drawer is open, so a pick waits until
	// the drawer has let go of it, which takes until after this effect.
	const picked = useRef<string | null>(null);
	useEffect(() => {
		if (open) {
			return;
		}
		const timer = window.setTimeout(() => {
			const id = picked.current;
			picked.current = null;
			if (id !== null) {
				onSelect(id);
			}
		}, 0);
		return () => window.clearTimeout(timer);
	}, [onSelect, open]);

	return (
		<div className="page-bleed sticky top-0 z-20 h-0 md:hidden">
			{campaign ? (
				<button
					aria-expanded={open}
					aria-haspopup="dialog"
					aria-label={`Change campaign, now ${campaign.set.name}, ${
						campaign.locked
							? "locked"
							: `${campaign.done} of ${campaign.steps.length} steps done`
					}`}
					className={cn(
						// The page keeps this much at the top free of what gets the
						// focus (globals.css): the bar stands there, so it counts as
						// lower, and the focus does not scroll the page.
						"-scroll-mt-14 scroll-mb-14",
						"absolute inset-x-0 top-0 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
						BAR_LOOK,
						!shown && "invisible opacity-0"
					)}
					data-campaign-switch={shown ? "shown" : "hidden"}
					data-viewed={campaign.set.id}
					onClick={() => setOpen(true)}
					type="button"
				>
					<BarRow
						campaign={campaign}
						lane={laneOf(campaign.set, list.show)}
						nowMs={list.nowMs}
					>
						<ChevronsUpDownIcon
							aria-hidden="true"
							className="size-4 shrink-0 self-center text-muted-foreground"
						/>
					</BarRow>
				</button>
			) : null}
			{mounted ? (
				<CampaignDrawer
					{...list}
					nothing={nothing}
					onOpenChange={setOpen}
					onSelect={(id) => {
						picked.current = id;
						setOpen(false);
					}}
					open={open}
				/>
			) : null}
		</div>
	);
}
