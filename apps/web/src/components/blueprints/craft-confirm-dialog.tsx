"use client";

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
import { ItemImg, itemFrame, QualityDot } from "@/components/items/item-image";
import { fromBasic } from "@/components/items/preview/preview-from";
import { ColouredText } from "@/components/name-tags/coloured-text";
import { countLabel } from "@/lib/format";

import { stackCopies } from "./group";
import { outputPhrase } from "./labels";
import { resultTradable } from "./rules";
import type { Blueprint, OwnedItem } from "./types";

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
				<ul
					aria-label="Items that will be destroyed"
					className="max-h-[40vh] space-y-1.5 overflow-y-auto"
				>
					{stackCopies(items).map(({ key, items: copies }) => {
						const item = copies[0] as OwnedItem;
						return (
							<li className="flex items-center gap-2.5 text-sm" key={key}>
								<span
									className="item-frame flex size-9 shrink-0 items-center justify-center p-1"
									{...itemFrame(item.quality)}
								>
									<ItemImg
										alt=""
										image={item.image}
										preview={fromBasic(item)}
										size={36}
									/>
								</span>
								<span className="min-w-0 flex-1 truncate">
									<QualityDot className="mr-1.5" quality={item.quality} />
									{item.quality} <ColouredText text={item.name} />
									{item.tradable ? "" : " (untradable)"}
								</span>
								<span className="font-semibold tabular-nums">
									× {copies.length}
								</span>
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
							<dd className="text-right font-medium">No credits, no gems</dd>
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
