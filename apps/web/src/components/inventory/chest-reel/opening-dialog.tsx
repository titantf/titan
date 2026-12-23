"use client";

import { plainText } from "@hype/contracts/colour-codes";
import { unusualLine } from "@hype/contracts/unusual-effects";
import { Button } from "@hype/ui/components/button";
import { Checkbox } from "@hype/ui/components/checkbox";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { cn } from "@hype/ui/lib/utils";
import { ArrowUpIcon, KeyRoundIcon, PackageOpenIcon } from "lucide-react";
import { type CSSProperties, useState } from "react";
import { ConfettiBurst } from "@/components/core/micro/confetti-burst";
import { SfxToggle } from "@/components/core/micro/sfx-toggle";
import { itemKindLabel } from "@/components/items/item-type-info";
import { UnusualPill } from "@/components/items/unusual-mark";
import { ColouredText } from "@/components/name-tags/coloured-text";
import {
	ItemRevealCard,
	rolledLine,
} from "@/components/unbox/item-reveal-card";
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

/** Under the title; the reel is only spoken of while it rolls. */
function openingLine(many: boolean, landed: boolean): string {
	if (!many) {
		return "It is already in your inventory.";
	}
	return landed
		? "Everything is already in your inventory."
		: "The reel stops on your best pull. Everything is already in your inventory.";
}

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
	const rolled = rolledLine(featured.level, featured.item.levelRange);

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
					<DialogDescription>{openingLine(many, landed)}</DialogDescription>
				</DialogHeader>

				{/* On a phone the landed card stands beside its words, so all of it
				    fits the half-height drawer (unbox-reveal.css). */}
				<div
					className="ir-landing"
					data-landed={landed ? "" : undefined}
					data-many={many ? "" : undefined}
				>
					{landed ? (
						// After the spin the pull turns over on its own card (#852).
						<div
							className="ir-inline"
							style={{ "--rar": color } as CSSProperties}
						>
							<ItemRevealCard
								item={{
									...featured.item,
									level: featured.level ?? null,
									unusual: featured.unusual ?? null,
								}}
								key={featured.inventoryId}
								size="md"
							/>
						</div>
					) : (
						<ChestReel
							fillers={fillers}
							onLanded={() => setLanded(true)}
							seed={featured.inventoryId}
							skip={skipped}
							won={featured.item}
						/>
					)}

					<OpeningStatus
						count={results.length}
						featured={featured}
						landed={landed}
						rolled={rolled}
					/>
				</div>

				{landed && many ? <HaulGrid results={results} /> : null}

				{/* The name pins it to the drawer's foot on a phone (drawer-phone.css). */}
				<div
					className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 max-sm:-mx-4 max-sm:bg-popover max-sm:px-4 max-sm:pt-2"
					data-slot="opening-footer"
				>
					<div className="flex items-center gap-2 text-sm">
						<Checkbox
							checked={skipRoll}
							id="chest-skip-roll"
							onCheckedChange={(checked) => onSkipRollChange(checked === true)}
						/>
						<label className="text-muted-foreground" htmlFor="chest-skip-roll">
							Skip the roll
							<span className={cn(landed && "max-sm:sr-only")}> next time</span>
						</label>
						<SfxToggle />
					</div>
					<div className="flex flex-wrap items-center gap-2">
						{landed ? (
							<LandedActions
								busy={busy}
								featured={featured}
								many={many}
								onClose={onClose}
								onOpenAnother={onOpenAnother}
							/>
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

/** Under the card: "Rolling", then what landed (read out to screen readers). */
function OpeningStatus({
	count,
	featured,
	landed,
	rolled,
}: {
	count: number;
	featured: ChestResult;
	landed: boolean;
	rolled: string;
}) {
	return (
		<div
			aria-live="polite"
			className={cn(
				"min-h-8 text-center",
				landed && "max-sm:min-w-0 max-sm:flex-1 max-sm:text-left"
			)}
			role="status"
		>
			{landed ? (
				<>
					<p className="sr-only">
						{featured.item.quality} {plainText(featured.item.name)},{" "}
						{itemKindLabel({ ...featured.item, level: featured.level })}
						{featured.unusual ? `, ${unusualLine(featured.unusual)}` : null}
					</p>
					<p className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-muted-foreground text-sm max-sm:flex-col max-sm:items-start max-sm:gap-2">
						{count > 1 ? <span>Best pull of {count}</span> : null}
						{rolled ? <span>{rolled}</span> : null}
						<ResultPills result={featured} />
					</p>
				</>
			) : (
				<p className="pt-3 text-muted-foreground text-sm">Rolling</p>
			)}
		</div>
	);
}

/** Every item from a multi-chest open; a tile copies its preview command. */
function HaulGrid({ results }: { results: ChestResult[] }) {
	return (
		<ItemGrid className="shrink-0 sm:max-h-[38vh] sm:overflow-y-auto">
			{results.map((r) => (
				<ItemTile
					badge={
						r.upgraded ? (
							<span className="absolute bottom-0.5 left-0.5 flex size-4 items-center justify-center rounded-full bg-success text-background">
								<ArrowUpIcon aria-label="Rarity upgrade" className="size-3" />
							</span>
						) : null
					}
					item={{
						...r.item,
						level: r.level ?? null,
						unusual: r.unusual ?? null,
					}}
					key={r.inventoryId}
					onClick={() =>
						copyToClipboard(previewCommand(r.item), "Preview command")
					}
				/>
			))}
		</ItemGrid>
	);
}

/** After the landing: copy the preview command (one chest), open another, done. */
function LandedActions({
	busy,
	featured,
	many,
	onClose,
	onOpenAnother,
}: {
	busy: boolean;
	featured: ChestResult;
	many: boolean;
	onClose: () => void;
	onOpenAnother?: () => void;
}) {
	return (
		<>
			{/* For the game's console, so not on a phone. */}
			{many ? null : (
				<Button
					className="max-sm:hidden"
					onClick={() =>
						copyToClipboard(previewCommand(featured.item), "Preview command")
					}
					variant="ghost"
				>
					Copy preview command
				</Button>
			)}
			{onOpenAnother ? (
				<Button disabled={busy} onClick={onOpenAnother} variant="secondary">
					<PackageOpenIcon />
					Open another
				</Button>
			) : null}
			<Button onClick={onClose}>Done</Button>
		</>
	);
}

/** The pills after the landed item: its Unusual effect (#1449), a rarity upgrade, a Golden Key's second roll (#1050). */
function ResultPills({ result }: { result: ChestResult }) {
	return (
		<>
			{result.unusual ? <UnusualPill unusual={result.unusual} /> : null}
			{result.upgraded ? (
				<span className="inline-flex items-center gap-1 rounded-full bg-success/15 px-2 py-0.5 font-medium text-success text-xs">
					<ArrowUpIcon aria-hidden className="size-3" />
					Rarity upgrade
				</span>
			) : null}
			{result.goldenKey ? (
				<span className="inline-flex items-center gap-1 rounded-full bg-warning/15 px-2 py-0.5 font-medium text-warning text-xs">
					<KeyRoundIcon aria-hidden className="size-3" />
					Golden Key: kept over{" "}
					<ColouredText text={result.goldenKey.other.name} />
				</span>
			) : null}
		</>
	);
}
