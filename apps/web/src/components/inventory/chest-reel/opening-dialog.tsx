"use client";

import { plainText, shownName } from "@hype/contracts/colour-codes";
import { shinyName } from "@hype/contracts/shiny";
import { unusualLine } from "@hype/contracts/unusual-effects";
import { Button } from "@hype/ui/components/button";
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
import { ItemGrid, ItemTile } from "@/components/items/item-tile";
import { itemKindLabel } from "@/components/items/item-type-info";
import { ShinyPill } from "@/components/items/shiny-mark";
import { UnusualPill } from "@/components/items/unusual-pill";
import { ColouredText } from "@/components/name-tags/coloured-text";
import {
	ItemRevealCard,
	rolledLine,
} from "@/components/unbox/item-reveal-card";
import { useT } from "@/i18n/provider";
import type { Translate } from "@/i18n/translate";
import { qualityColor } from "@/lib/items";

import { previewCommand } from "../constants";
import { EquipButton } from "../equip-button";
import { copyToClipboard } from "../hooks";
import { itemNow } from "../item-now";
import { BoughtNow } from "../item-now-button";
import type { ChestResult, ItemDef } from "../types";
import { ChestReel } from "./chest-reel";
import { OpeningFooter } from "./opening-footer";
import { bestPull } from "./reel-model";
import "@/unbox.css";
import "@/brand-cards.css";

/** One press of "Unbox": what came out, and tiles for the reel. */
export interface OpeningSession {
	/** Other things the chest could have given (empty: no roll, plain reveal). */
	fillers: ItemDef[];
	results: ChestResult[];
}

const openingTitle = (count: number, t: Translate) =>
	count === 1
		? t("Opening your chest")
		: t("Opening {count} chests", { count });

const unboxedTitle = (count: number, t: Translate) =>
	count === 1
		? t("You unboxed {count} item", { count })
		: t("You unboxed {count} items", { count });

/** Under the title; the reel is only spoken of while it rolls. */
function openingLine(many: boolean, landed: boolean, t: Translate): string {
	if (!many) {
		return t("It is already in your inventory.");
	}
	return landed
		? t("Everything is already in your inventory.")
		: t(
				"The reel stops on your best pull. Everything is already in your inventory."
			);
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
	onOpenAnother,
	onClose,
	busy,
}: {
	session: OpeningSession;
	skipRoll: boolean;
	onOpenAnother?: () => void;
	onClose: () => void;
	busy: boolean;
}) {
	const t = useT();
	const { fillers } = session;
	// A Time Capsule gives two items (#935).
	const results = session.results.flatMap((result): ChestResult[] =>
		result.bonus ? [result, result.bonus] : [result]
	);
	const sets = session.results.flatMap(
		({ chemistrySet }) => chemistrySet ?? []
	);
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
							? unboxedTitle(results.length, t)
							: openingTitle(session.results.length, t)}
					</DialogTitle>
					<DialogDescription>{openingLine(many, landed, t)}</DialogDescription>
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
								item={featured.item}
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
				{landed && sets.length > 0 ? <OnTop sets={sets} /> : null}

				<OpeningFooter label="Skip the roll" settled={landed}>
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
							{t("Skip")}
						</Button>
					)}
				</OpeningFooter>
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
	const t = useT();
	return (
		<div
			aria-live="polite"
			className={cn(
				"min-h-8 text-center",
				landed && "max-md:min-w-0 max-md:flex-1 max-md:text-left"
			)}
			role="status"
		>
			{landed ? (
				<>
					<p className="sr-only">
						{shinyName(
							featured.item.shiny,
							`${featured.item.quality} ${plainText(featured.item.name)}`
						)}
						, {itemKindLabel({ ...featured.item, level: featured.level })}
						{featured.unusual ? `, ${unusualLine(featured.unusual)}` : null}
					</p>
					<p className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-muted-foreground text-sm max-md:flex-col max-md:items-start max-md:gap-2">
						{count > 1 ? (
							<span>{t("Best pull of {count}", { count })}</span>
						) : null}
						{rolled ? <span>{rolled}</span> : null}
						<ResultPills result={featured} />
					</p>
				</>
			) : (
				<p className="pt-3 text-muted-foreground text-sm">{t("Rolling")}</p>
			)}
		</div>
	);
}

/** Every item from a multi-chest open; a tile copies its preview command. */
function HaulGrid({ results }: { results: ChestResult[] }) {
	const t = useT();
	return (
		<ItemGrid className="shrink-0 md:max-h-[38vh] md:overflow-y-auto">
			{results.map((r) => (
				<ItemTile
					badge={
						r.upgraded ? (
							<span className="absolute bottom-0.5 left-0.5 flex size-4 items-center justify-center rounded-full bg-success text-background">
								<ArrowUpIcon
									aria-label={t("Rarity upgrade")}
									className="size-3"
								/>
							</span>
						) : null
					}
					copyId={r.inventoryId}
					item={r.item}
					key={r.inventoryId}
					onClick={() =>
						copyToClipboard(previewCommand(r.item), "Preview command")
					}
				/>
			))}
		</ItemGrid>
	);
}

/** The Chemistry Sets that dropped on top of what the chests gave (rare). */
function OnTop({ sets }: { sets: ItemDef[] }) {
	const t = useT();
	return (
		<div className="flex shrink-0 flex-wrap items-center justify-center gap-x-3 gap-y-2 text-sm">
			<span className="text-muted-foreground">{t("Came on top")}</span>
			{sets.map((set, index) => (
				<span
					className="flex min-w-0 items-center gap-2"
					// biome-ignore lint/suspicious/noArrayIndexKey: two chests can drop the same set, and the list never changes
					key={index}
				>
					<ItemTile item={set} size="sm" />
					<span className="min-w-0 break-words font-medium">
						{plainText(set.name)}
					</span>
				</span>
			))}
		</div>
	);
}

/** Equip, open or use the one thing that came out, right here (#2030). */
function LandedItem({
	onClose,
	result: { inventoryId, item },
}: {
	onClose: () => void;
	result: ChestResult;
}) {
	return (
		<>
			<EquipButton
				brief
				className="max-w-48"
				item={{ ...item, copyId: inventoryId }}
				onEquip={() => {
					// The item's window asks for the loadout and the slot.
					onClose();
					itemNow({ copyId: inventoryId, want: "window" });
				}}
				size="default"
			/>
			<BoughtNow
				itemId={item.itemId}
				onPress={onClose}
				size="default"
				variant="outline"
			/>
		</>
	);
}

/** After the landing: what to do with it (one chest), open another, done. */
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
	const t = useT();
	return (
		<>
			{many ? null : (
				<>
					{/* For the game's console, so not on a phone. */}
					<Button
						className="max-md:hidden"
						onClick={() =>
							copyToClipboard(previewCommand(featured.item), "Preview command")
						}
						variant="ghost"
					>
						{t("Copy preview command")}
					</Button>
					<LandedItem onClose={onClose} result={featured} />
				</>
			)}
			{onOpenAnother ? (
				<Button busy={busy} onClick={onOpenAnother} variant="secondary">
					<PackageOpenIcon />
					{t("Open another")}
				</Button>
			) : null}
			<Button onClick={onClose}>{t("Done")}</Button>
		</>
	);
}

/** The pills after the landed item: Shiny (#313), its Unusual effect (#1449), a rarity upgrade, a Golden Key's second roll (#1050). */
function ResultPills({ result }: { result: ChestResult }) {
	const t = useT();
	return (
		<>
			{result.item.shiny ? <ShinyPill /> : null}
			{result.unusual ? <UnusualPill unusual={result.unusual} /> : null}
			{result.upgraded ? (
				<span className="inline-flex items-center gap-1 rounded-full bg-success/15 px-2 py-0.5 font-medium text-success text-xs">
					<ArrowUpIcon aria-hidden className="size-3" />
					{t("Rarity upgrade")}
				</span>
			) : null}
			{result.goldenKey ? (
				<span className="inline-flex items-center gap-1 rounded-full bg-warning/15 px-2 py-0.5 font-medium text-warning text-xs">
					<KeyRoundIcon aria-hidden className="size-3" />
					Golden Key: kept over{" "}
					<ColouredText text={shownName(result.goldenKey.other)} />
				</span>
			) : null}
		</>
	);
}
