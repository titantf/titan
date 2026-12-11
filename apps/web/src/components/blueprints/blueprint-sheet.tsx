"use client";

import type { ReactNode } from "react";

import { QualityTag } from "@/components/items/item-image";
import { countLabel } from "@/lib/format";

import { sheetRows } from "./group";
import {
	CATEGORY_LABEL,
	issueChip,
	outputPhrase,
	outputQuality,
	sheetNumber,
} from "./labels";
import type { SheetPhase } from "./output-drawing";
import { OutputDrawing } from "./output-drawing";
import type { Picks, Slot, SlotIssue } from "./rules";
import { resultTradable, slotsOf } from "./rules";
import { Dimension, SheetArrow, SlotButton } from "./sheet-parts";
import type { Blueprint, CraftRecord, GoneReason } from "./types";

function Cell({ label, children }: { label: string; children: ReactNode }) {
	return (
		<div>
			<p className="bp-label">{label}</p>
			<div className="mt-0.5 text-sm font-medium">{children}</div>
		</div>
	);
}

/**
 * The blueprint as a sheet of drawing paper: the input slots under their
 * dimension lines, an arrow, the output drawing, and the title block with
 * what the craft destroys, makes and costs. It draws what it is given; the
 * workbench owns the picks.
 */
export function BlueprintSheet({
	blueprint,
	picks,
	issues,
	gone = {},
	activeKey,
	phase,
	result,
	limit,
	viewerName,
	onSlot,
}: {
	blueprint: Blueprint;
	picks: Picks;
	issues: Record<string, SlotIssue>;
	/** Why a picked item is gone, by inventory row id (from the server). */
	gone?: Record<string, GoneReason>;
	activeKey: string | null;
	phase: SheetPhase;
	result: CraftRecord | null;
	/** Crafts left today, or null without a limit. */
	limit: number | null;
	/** Null when signed out: the sheet is read only. */
	viewerName: string | null;
	onSlot: (slot: Slot) => void;
}) {
	const slots = slotsOf(blueprint);
	const placed = slots.filter((s) => picks[s.key] && !issues[s.key]).length;
	const ready = placed === slots.length;
	const picked = Object.values(picks);
	const tradable = result ? result.tradable : resultTradable(picked);
	const bound = picked.find((item) => !item.tradable);
	const quality = result?.result.quality ?? outputQuality(blueprint.output);
	let status: "draft" | "ready" | "built" = ready ? "ready" : "draft";
	if (phase === "revealed") {
		status = "built";
	}

	return (
		<section
			aria-labelledby="bp-sheet-title"
			className="bp bp-sheet"
			data-phase={phase}
		>
			<header className="relative px-5 pt-6 sm:px-7">
				<p className="bp-label">
					{sheetNumber(blueprint.number)} · {CATEGORY_LABEL[blueprint.category]}
				</p>
				<h1
					className="font-display mt-1 text-[clamp(1.75rem,7vw,2.5rem)] leading-[0.95] font-extrabold text-balance uppercase"
					id="bp-sheet-title"
				>
					{blueprint.name}
				</h1>
				<p className="text-muted-foreground mt-2 max-w-prose text-sm">
					{blueprint.description}
				</p>
			</header>

			<div className="relative grid gap-5 px-5 py-6 sm:px-7 md:grid-cols-[minmax(0,1fr)_3rem_auto] md:items-center md:gap-3">
				<div className="space-y-5">
					{sheetRows(blueprint).map((row) => (
						<div className="w-fit max-w-full space-y-2.5" key={row.key}>
							<Dimension label={row.label} />
							<div className="bp-slots">
								{row.slots.map((slot) => (
									<SlotButton
										active={activeKey === slot.key}
										delayMs={(slot.number - 1) * 70}
										destroyed={phase === "revealed"}
										issue={issueChip(
											issues[slot.key],
											gone[picks[slot.key]?.id ?? ""]
										)}
										key={slot.key}
										onClick={() => onSlot(slot)}
										picked={picks[slot.key]}
										readOnly={!viewerName || phase === "crafting"}
										slot={slot}
									/>
								))}
							</div>
						</div>
					))}
				</div>
				<SheetArrow />
				<div className="flex flex-col items-center gap-3 [--bp-out:10rem] md:[--bp-out:13rem]">
					<OutputDrawing
						filled={placed}
						output={blueprint.output}
						phase={phase}
						result={result?.result}
						total={slots.length}
					/>
					<div className="text-center">
						<p className="text-sm font-semibold">
							{result
								? `${result.quantity > 1 ? `${result.quantity} × ` : ""}${result.result.name}`
								: outputPhrase(blueprint.output)}
						</p>
						<QualityTag
							className="text-foreground font-medium"
							quality={quality}
						/>
					</div>
				</div>
			</div>

			<div className="bp-block">
				<Cell label="Destroys">
					{countLabel(slots.length, "item")}, for good
				</Cell>
				<Cell label="Makes">{outputPhrase(blueprint.output)}</Cell>
				<Cell label="Result">
					{tradable ? "Tradable" : "Untradable"}
					{tradable || !bound ? null : (
						<span className="text-muted-foreground block text-xs font-normal">
							{bound.name} is untradable
						</span>
					)}
				</Cell>
				<Cell label="Costs">No credits, no gems</Cell>
				<Cell label="Today">
					{limit === null
						? "No daily limit"
						: `${limit} of ${blueprint.dailyLimit} left`}
				</Cell>
				<Cell label="Status">
					<span className="flex flex-wrap items-center gap-x-2 gap-y-1">
						<span className="bp-stamp" data-status={status}>
							{status}
						</span>
						{status === "draft" ? (
							<span className="text-muted-foreground text-xs font-normal tabular-nums">
								{placed} of {slots.length} placed
							</span>
						) : null}
						{status === "built" && viewerName ? (
							<span className="text-muted-foreground text-xs font-normal">
								by {viewerName}
							</span>
						) : null}
					</span>
				</Cell>
			</div>
		</section>
	);
}
