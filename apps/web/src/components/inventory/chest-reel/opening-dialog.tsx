"use client";

import { Button } from "@hype/ui/components/button";
import { Checkbox } from "@hype/ui/components/checkbox";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { ArrowUpIcon, PackageOpenIcon } from "lucide-react";
import { useState } from "react";
import { ConfettiBurst } from "@/components/core/micro/confetti-burst";
import { ColouredText } from "@/components/name-tags/coloured-text";
import { qualityColor } from "@/lib/items";

import { previewCommand } from "../constants";
import { copyToClipboard } from "../hooks";
import { ItemGrid, ItemTile } from "../item-tile";
import type { ChestResult, ItemDef } from "../types";
import { ChestReel } from "./chest-reel";
import { bestPull } from "./reel-model";

/** One press of "Unbox": what came out, and tiles for the reel. */
export interface OpeningSession {
	/** Other things the chest could have given (empty: no roll, plain reveal). */
	fillers: ItemDef[];
	results: ChestResult[];
}

const chestsLabel = (count: number) =>
	count === 1 ? "your chest" : `${count} chests`;

/**
 * The opening itself: the reel rolls and lands on the won item (on the best
 * of them when several chests were opened), then the item is named, and
 * the rest of the haul is listed. Everything shown is already in the
 * inventory.
 */
export function OpeningDialog({
	session,
	skipRoll,
	onSkipRollChange,
	onOpenAnother,
	onClose,
	busy,
}: {
	session: OpeningSession;
	skipRoll: boolean;
	onSkipRollChange: (skip: boolean) => void;
	onOpenAnother?: () => void;
	onClose: () => void;
	busy: boolean;
}) {
	const { fillers, results } = session;
	const featured = bestPull(results);
	const [landed, setLanded] = useState(false);
	const [skipped, setSkipped] = useState(skipRoll);
	if (!featured) {
		return null;
	}
	const many = results.length > 1;
	const color = qualityColor(featured.item.quality);

	return (
		<Dialog onOpenChange={(open) => (open ? null : onClose())} open>
			<DialogContent className="overflow-hidden sm:max-w-2xl">
				{landed ? (
					<ConfettiBurst
						className="top-24"
						count={featured.upgraded ? 44 : 28}
						key={featured.inventoryId}
						spread={170}
					/>
				) : null}
				<DialogHeader>
					<DialogTitle>
						{landed
							? `You unboxed ${results.length} ${many ? "items" : "item"}`
							: `Opening ${chestsLabel(results.length)}`}
					</DialogTitle>
					<DialogDescription>
						{many
							? "The reel stops on your best pull. Everything is already in your inventory."
							: "It is already in your inventory."}
					</DialogDescription>
				</DialogHeader>

				<ChestReel
					fillers={fillers}
					onLanded={() => setLanded(true)}
					seed={featured.inventoryId}
					skip={skipped}
					won={featured.item}
				/>

				{/* Reserved height: the dialog does not jump when the reel stops. */}
				<div aria-live="polite" className="min-h-16 text-center" role="status">
					{landed ? (
						<>
							<p
								className="font-display font-extrabold text-2xl uppercase leading-tight"
								style={{ color }}
							>
								{featured.item.quality}{" "}
								<ColouredText text={featured.item.name} />
							</p>
							<p className="mt-1 flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-muted-foreground text-sm">
								{many ? <span>Best pull of {results.length}</span> : null}
								<span>{featured.item.type}</span>
								{featured.upgraded ? (
									<span className="inline-flex items-center gap-1 rounded-full bg-success/15 px-2 py-0.5 font-medium text-success text-xs">
										<ArrowUpIcon aria-hidden className="size-3" />
										Rarity upgrade
									</span>
								) : null}
							</p>
						</>
					) : (
						<p className="pt-3 text-muted-foreground text-sm">Rolling</p>
					)}
				</div>

				{landed && many ? (
					<ItemGrid className="max-h-[38vh] overflow-y-auto">
						{results.map((r) => (
							<ItemTile
								badge={
									r.upgraded ? (
										<span className="absolute bottom-0.5 left-0.5 flex size-4 items-center justify-center rounded-full bg-success text-background">
											<ArrowUpIcon
												aria-label="Rarity upgrade"
												className="size-3"
											/>
										</span>
									) : null
								}
								item={r.item}
								key={r.inventoryId}
								onClick={() =>
									copyToClipboard(previewCommand(r.item), "Preview command")
								}
							/>
						))}
					</ItemGrid>
				) : null}

				<div className="flex flex-wrap items-center justify-between gap-3">
					<div className="flex items-center gap-2 text-sm">
						<Checkbox
							checked={skipRoll}
							id="chest-skip-roll"
							onCheckedChange={(checked) => onSkipRollChange(checked === true)}
						/>
						<label className="text-muted-foreground" htmlFor="chest-skip-roll">
							Skip the roll next time
						</label>
					</div>
					<div className="flex flex-wrap items-center gap-2">
						{landed ? (
							<>
								{many ? null : (
									<Button
										onClick={() =>
											copyToClipboard(
												previewCommand(featured.item),
												"Preview command"
											)
										}
										variant="ghost"
									>
										Copy preview command
									</Button>
								)}
								{onOpenAnother ? (
									<Button
										disabled={busy}
										onClick={onOpenAnother}
										variant="secondary"
									>
										<PackageOpenIcon />
										Open another
									</Button>
								) : null}
								<Button onClick={onClose}>Done</Button>
							</>
						) : (
							<Button onClick={() => setSkipped(true)} variant="secondary">
								Skip
							</Button>
						)}
					</div>
				</div>
			</DialogContent>
		</Dialog>
	);
}
