"use client";

import type { InventoryRow } from "@hype/contracts/inventory";
import { shownColourSpec } from "@hype/contracts/item-paint";
import { TITLE_ITEM_TYPE } from "@hype/contracts/player-titles";
import {
	isResizableItemType,
	parseTitleSize,
	TITLE_SIZE_MAX,
	TITLE_SIZE_MIN,
	TITLE_SIZE_NORMAL,
	TITLE_SIZE_STEP,
} from "@hype/contracts/title-size";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { Slider } from "@hype/ui/components/slider";
import { useMutation } from "@tanstack/react-query";
import { ScalingIcon } from "lucide-react";
import { useState } from "react";

import {
	useActionError,
	useInvalidateWithout,
} from "@/components/inventory/hooks";
import { shownWords } from "@/components/paint/paint-look";
import { ToolTargetList } from "@/components/tool-items/tool-target-list";
import { useToolTargets } from "@/components/tool-items/use-tool-targets";
import { toast } from "@/lib/toast";

import { SizedTitle } from "./sized-title";
import { applyTitleSize } from "./title-size-api";

/** The size a picker opens on for a title nobody resized. */
const FIRST_SIZE = 125;

/** The size slider, with its limits and the normal size written under it. */
function SizeSlider({
	percent,
	onChange,
}: {
	percent: number;
	onChange: (percent: number) => void;
}) {
	return (
		<div className="grid gap-2">
			<div className="flex items-baseline justify-between gap-3">
				<span className="font-medium text-sm">Size</span>
				<output className="font-semibold text-sm tabular-nums">
					{percent}%{percent === TITLE_SIZE_NORMAL ? " (normal)" : ""}
				</output>
			</div>
			<Slider
				max={TITLE_SIZE_MAX}
				min={TITLE_SIZE_MIN}
				onValueChange={(next) => {
					const size = Array.isArray(next) ? next[0] : next;
					if (typeof size === "number") {
						onChange(size);
					}
				}}
				step={TITLE_SIZE_STEP}
				thumbLabel="Title size in percent"
				value={[percent]}
			/>
			<div className="flex justify-between text-muted-foreground text-xs tabular-nums">
				<span>Smallest {TITLE_SIZE_MIN}%</span>
				<span>Largest {TITLE_SIZE_MAX}%</span>
			</div>
		</div>
	);
}

/** What pressing Resize does to the title it is used on, or why it cannot. */
function sizeNote(now: number | null, percent: number): string | null {
	if (percent === TITLE_SIZE_NORMAL) {
		return now === null
			? "This is its size already."
			: "For the normal size, reset the title from its own window. That is free.";
	}
	if (now === null) {
		return null;
	}
	return now === percent
		? "This is its size already."
		: `Replaces its ${now}% size.`;
}

/**
 * Using a Title Resizer (#1676): pick one of your titles and a size, see the
 * title above your character at that size, and resize it. On a phone the
 * window is the bottom drawer every dialog is, and scrolls.
 */
export function TitleSizePicker({
	tool,
	open,
	onOpenChange,
	onDone,
}: {
	/** The Title Resizer copy being used. */
	tool: InventoryRow;
	open: boolean;
	onOpenChange: (open: boolean) => void;
	/** After the title was resized (the tool is gone). */
	onDone?: () => void;
}) {
	const [chosenId, setChosenId] = useState<string | null>(null);
	const [chosenSize, setChosenSize] = useState<number | null>(null);
	const itemsGone = useInvalidateWithout();
	const refused = useActionError();
	const titles = useToolTargets({
		category: TITLE_ITEM_TYPE,
		enabled: open,
		fits: isResizableItemType,
	});
	const rows = titles.data ?? [];
	// The first one, until they pick: a pick that is gone is not swapped for another.
	const target =
		(chosenId ? rows.find((row) => row.id === chosenId) : rows[0]) ?? null;
	const now = target?.titleSize?.percent ?? null;
	const percent = chosenSize ?? now ?? FIRST_SIZE;
	const ready =
		target !== null && percent !== now && parseTitleSize(percent) !== null;
	const note = target ? sizeNote(now, percent) : null;

	const resize = useMutation({
		mutationFn: (row: InventoryRow) => applyTitleSize(row.id, tool.id, percent),
		onError: (error, row) => {
			setChosenId(row.id);
			return refused(error);
		},
		onSuccess: (_, row) => {
			toast.success(
				`${shownWords(row.name)} now shows at ${percent}% of the normal size.`
			);
			onOpenChange(false);
			onDone?.();
			itemsGone(tool.id);
		},
	});

	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent className="sm:max-w-lg">
				<DialogHeader>
					<DialogTitle className="flex items-center gap-2">
						<ScalingIcon aria-hidden className="size-5" />
						Title Resizer
					</DialogTitle>
					<DialogDescription>
						Makes one of your titles bigger or smaller above your head in game.
						Its paint stays. Resizing again changes the size; you can go back to
						the normal size any time. The Title Resizer is used up.
					</DialogDescription>
				</DialogHeader>
				{target ? (
					<>
						<SizedTitle
							percent={percent}
							spec={shownColourSpec(target)}
							words={shownWords(target.name)}
						/>
						<SizeSlider onChange={setChosenSize} percent={percent} />
					</>
				) : null}
				<ToolTargetList
					markOf={(row) =>
						row.titleSize ? <span>{row.titleSize.percent}%</span> : null
					}
					onPick={(id) => {
						setChosenId(id);
						setChosenSize(null);
					}}
					query={titles}
					specOf={shownColourSpec}
					target={target}
					words="titles"
				/>
				<DialogFooter className="sm:items-center">
					{note ? (
						<p className="text-muted-foreground text-xs sm:mr-auto">{note}</p>
					) : null}
					<Button onClick={() => onOpenChange(false)} variant="outline">
						Cancel
					</Button>
					<Button
						busy={resize.isPending}
						disabled={!ready}
						onClick={() => (target ? resize.mutate(target) : undefined)}
					>
						<ScalingIcon />
						{resize.isPending ? "Resizing…" : "Resize title"}
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
