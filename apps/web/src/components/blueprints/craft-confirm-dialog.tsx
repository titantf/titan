"use client";

import { craftFee, resultTradable } from "@hype/contracts/blueprint-rules";
import type { Blueprint, OwnedItem } from "@hype/contracts/blueprints";
import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
} from "@hype/ui/components/alert-dialog";

import { Credits } from "@/components/core/num";
import { QualityDot } from "@/components/items/item-image";
import { ItemTile } from "@/components/items/item-tile";
import { wearText } from "@/components/items/weapon-wear";
import { ColouredText } from "@/components/name-tags/coloured-text";
import { StatLines } from "@/components/tf2/stat-lines";
import { countLabel } from "@/lib/format";

import { stackCopies } from "./group";
import { outputPhrase } from "./labels";

/** What sets this copy apart: its durability and its stats. */
function OwnStats({ item }: { item: OwnedItem }) {
	return (
		<div className="space-y-1.5 text-muted-foreground text-xs tabular-nums">
			<p>{item.wear ? wearText(item.wear) : "Never wears"}</p>
			<StatLines className="text-xs" stats={item.stats ?? []} />
		</div>
	);
}

/**
 * The last step before a craft: every item that will be destroyed, by name,
 * then what comes out and what it costs. Nothing happens until the button
 * that says so is pressed.
 */
export function CraftConfirmDialog({
	blueprint,
	items,
	viewerName,
	open,
	onOpenChange,
	onConfirm,
}: {
	blueprint: Blueprint;
	/** The picked items, in slot order. */
	items: OwnedItem[];
	viewerName: string;
	open: boolean;
	onOpenChange: (open: boolean) => void;
	onConfirm: () => void;
}) {
	const tradable = resultTradable(items);
	const fee = craftFee(blueprint, items);
	const bound = items.find((item) => !item.tradable);
	return (
		<AlertDialog onOpenChange={onOpenChange} open={open}>
			<AlertDialogContent className="sm:max-w-md!">
				<AlertDialogHeader>
					<AlertDialogTitle>Craft {blueprint.name}?</AlertDialogTitle>
					<AlertDialogDescription>
						These {countLabel(items.length, "item")} will be destroyed. This
						cannot be undone.
					</AlertDialogDescription>
				</AlertDialogHeader>
				{/* In a phone's drawer the list keeps its full height and the
				    drawer scrolls: squeezed between the rest it had none. */}
				<ul
					aria-label="Items that will be destroyed"
					className="max-h-[40vh] space-y-1.5 overflow-y-auto max-md:max-h-none max-md:shrink-0 max-md:overflow-visible"
				>
					{stackCopies(items).map(({ key, items: copies }) => {
						const item = copies[0] as OwnedItem;
						return (
							<li className="flex items-center gap-2.5 text-sm" key={key}>
								<ItemTile item={item} size={36} tooltip={false} />
								<div className="min-w-0 flex-1">
									<span className="block truncate">
										<QualityDot className="mr-1.5" quality={item.quality} />
										{item.quality} <ColouredText text={item.name} />
										{item.tradable ? "" : " (untradable)"}
									</span>
									{item.single ? <OwnStats item={item} /> : null}
								</div>
								{item.single ? null : (
									<span className="font-semibold tabular-nums">
										× {copies.length}
									</span>
								)}
							</li>
						);
					})}
				</ul>
				<div className="space-y-1.5 rounded-lg bg-tint p-3 text-sm">
					<dl className="space-y-1.5">
						<div className="flex justify-between gap-4">
							<dt className="text-muted-foreground">You get</dt>
							<dd className="text-right font-medium">
								{outputPhrase(blueprint.output)}
							</dd>
						</div>
						<div className="flex justify-between gap-4">
							<dt className="text-muted-foreground">It will be</dt>
							<dd className="text-right font-medium">
								{tradable ? "Tradable" : "Untradable"}, crafted by {viewerName}
							</dd>
						</div>
						<div className="flex justify-between gap-4">
							<dt className="text-muted-foreground">Cost</dt>
							<dd className="text-right font-medium">
								{fee > 0 ? <Credits cents={fee} /> : "No credits, no gems"}
							</dd>
						</div>
					</dl>
					{tradable || !bound ? null : (
						<p className="text-muted-foreground text-xs">
							The result is untradable because {bound.name} is untradable.
						</p>
					)}
				</div>
				<AlertDialogFooter>
					<AlertDialogCancel>Keep my items</AlertDialogCancel>
					<AlertDialogAction
						onClick={() => {
							onOpenChange(false);
							onConfirm();
						}}
						variant="destructive"
					>
						Destroy {countLabel(items.length, "item")} and craft
					</AlertDialogAction>
				</AlertDialogFooter>
			</AlertDialogContent>
		</AlertDialog>
	);
}
