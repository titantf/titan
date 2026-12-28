"use client";

import { BottomSheet } from "@hype/ui/components/bottom-sheet";
import { type ReactNode, useRef } from "react";

import { ListSearch } from "@/components/site/list-search";

import { CampaignList, type ListProps } from "./campaign-list";

/**
 * The campaign list of a phone (titan#4589), in the shared bottom drawer with
 * its search. It opens at the campaign in view, with the focus there, so the
 * keyboard comes only for a tap on the search.
 */
export function CampaignDrawer({
	nothing,
	onOpenChange,
	open,
	...list
}: ListProps & {
	/** Shown in place of an empty list. */
	nothing: ReactNode;
	onOpenChange: (open: boolean) => void;
	open: boolean;
}) {
	const box = useRef<HTMLDivElement>(null);
	return (
		<BottomSheet
			initialFocus={() =>
				box.current?.querySelector<HTMLElement>('[aria-current="true"]') ??
				box.current
			}
			onOpenChange={onOpenChange}
			open={open}
			title="Campaigns"
		>
			<ListSearch
				className="shrink-0 px-4 pt-1 pb-3"
				label="Search campaigns"
				placeholder="Search steps, maps or rewards"
			/>
			<div
				className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-4 outline-none"
				data-campaign-list=""
				data-sheet-body=""
				ref={box}
				tabIndex={-1}
			>
				{list.groups.some((group) => group.sets.length > 0) ? (
					<CampaignList {...list} arrowsPick={false} />
				) : (
					<div className="px-2">{nothing}</div>
				)}
			</div>
		</BottomSheet>
	);
}
