"use client";

import { plainText } from "@hype/contracts/colour-codes";
import type { FlairKind, FlairLoadout } from "@hype/contracts/flair-catalog";
import { FLAIR, FLAIR_KIND_LABEL } from "@hype/contracts/flair-catalog";
import { qualityColor } from "@hype/contracts/items";
import { Button } from "@hype/ui/components/button";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "@hype/ui/components/tooltip";
import { cn } from "@hype/ui/lib/utils";
import Link from "next/link";
import { ItemGridSkeleton } from "@/components/inventory/item-tile";
import { itemFrame } from "@/components/items/item-image";
import { ColouredText } from "@/components/name-tags/coloured-text";

import { Swatch } from "./flair-preview";
import { useMyFlair } from "./use-my-flair";

/**
 * The backpack's "Cosmetics" category: every profile cosmetic the player
 * owns, as item tiles. A click wears it, or takes it off when worn. The
 * Loadout's profile look shows the same items by slot.
 */
export function BackpackCosmeticsView({
	owner,
	owned,
	equipped,
	search = "",
	pending = false,
	onWear,
}: {
	/** The viewer's SteamID64 (draws their own flair even with others off). */
	owner: string;
	owned: ReadonlySet<string>;
	equipped: FlairLoadout;
	search?: string;
	pending?: boolean;
	onWear: (kind: FlairKind, itemId: string | null) => void;
}) {
	const needle = search.trim().toLowerCase();
	const items = FLAIR.filter(
		(i) => owned.has(i.id) && (!needle || i.name.toLowerCase().includes(needle))
	);
	const worn = items.filter((i) => equipped[i.kind] === i.id).length;
	if (owned.size === 0) {
		return (
			<Empty className="border border-dashed">
				<EmptyHeader>
					<EmptyTitle>No cosmetics yet</EmptyTitle>
					<EmptyDescription>
						Hats, frames, backdrops, name styles, banners and effects land here
						when you get them from a season, a contract, the battle pass or the
						Shop.
					</EmptyDescription>
				</EmptyHeader>
				<Button
					nativeButton={false}
					render={<Link href="/wardrobe" />}
					variant="outline"
				>
					Browse cosmetics in the Shop
				</Button>
			</Empty>
		);
	}
	return (
		<div className="space-y-3">
			<div className="text-muted-foreground flex flex-wrap items-center justify-between gap-2 text-xs">
				<span>
					{items.length} cosmetics · {worn} worn. Click one to wear it or take
					it off.
				</span>
				<Link
					className="text-foreground font-medium underline-offset-4 hover:underline"
					href="/loadout#look"
				>
					See your look in Loadout
				</Link>
			</div>
			{items.length === 0 ? (
				<p className="text-muted-foreground text-sm">
					No cosmetics match "{search}".
				</p>
			) : (
				<div className="flex flex-wrap gap-2">
					{items.map((item) => {
						const on = equipped[item.kind] === item.id;
						const color = qualityColor(item.quality);
						return (
							<div
								className="flex w-20 flex-col items-center gap-1"
								key={item.id}
							>
								<Tooltip>
									<TooltipTrigger
										render={
											<button
												aria-label={`${item.quality} ${plainText(item.name)}, ${FLAIR_KIND_LABEL[item.kind]}. ${on ? "Worn: click to take it off." : "Click to wear it."}`}
												aria-pressed={on}
												className={cn(
													"item-frame relative flex size-20 items-center justify-center overflow-hidden p-1.5 disabled:cursor-not-allowed disabled:opacity-50",
													on &&
														"ring-foreground ring-offset-background ring-2 ring-offset-2"
												)}
												disabled={pending}
												onClick={() => onWear(item.kind, on ? null : item.id)}
												type="button"
												{...itemFrame(item.quality)}
											/>
										}
									>
										<span className="block w-full">
											<Swatch item={item} kind={item.kind} owner={owner} />
										</span>
										{on ? (
											<span className="bg-foreground text-background absolute top-1 left-1 rounded px-1 text-[9px] font-semibold uppercase">
												Worn
											</span>
										) : null}
									</TooltipTrigger>
									<TooltipContent className="max-w-64">
										<p className="font-medium" style={{ color }}>
											{item.quality} <ColouredText text={item.name} />
										</p>
										<p className="text-muted-foreground mt-1 text-xs">
											{FLAIR_KIND_LABEL[item.kind]}. {item.blurb}
										</p>
									</TooltipContent>
								</Tooltip>
								<span className="text-muted-foreground w-full truncate text-center text-[11px]">
									<ColouredText text={item.name} />
								</span>
							</div>
						);
					})}
				</div>
			)}
		</div>
	);
}

/** The backpack's Cosmetics category for the signed-in player. */
export function BackpackCosmetics({
	owner,
	search,
}: {
	owner: string;
	search?: string;
}) {
	const { equip, mine } = useMyFlair();
	if (mine.isPending) {
		return <ItemGridSkeleton count={12} />;
	}
	if (mine.isError) {
		return (
			<p className="text-muted-foreground text-sm">
				Your cosmetics could not be loaded. Try again in a moment.
			</p>
		);
	}
	return (
		<BackpackCosmeticsView
			equipped={mine.data.equipped}
			onWear={(kind, itemId) => equip.mutate({ itemId, kind })}
			owned={new Set(mine.data.owned)}
			owner={owner}
			pending={equip.isPending}
			search={search}
		/>
	);
}
