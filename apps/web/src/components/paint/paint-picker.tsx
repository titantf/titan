"use client";

import type { InventoryRow } from "@hype/contracts/inventory";
import {
	CUSTOM_PAINT_KEY,
	DEFAULT_CUSTOM_SPEC,
	isTintedItemType,
	PAINTABLE_WORDS,
	paintName,
	parsePaintSpec,
	shownColourSpec,
} from "@hype/contracts/item-paint";
import { TITLE_ITEM_TYPE } from "@hype/contracts/player-titles";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { ToggleGroup, ToggleGroupItem } from "@hype/ui/components/toggle-group";
import { cn } from "@hype/ui/lib/utils";
import { useMutation } from "@tanstack/react-query";
import { PaintbrushIcon } from "lucide-react";
import { useState } from "react";
import { useItemView } from "@/components/commerce/use-item-view";
import {
	useActionError,
	useInvalidateWithout,
} from "@/components/inventory/hooks";
import { NameTagShelf } from "@/components/name-tags/name-tag-shelf";
import { ToolTargetList } from "@/components/tool-items/tool-target-list";
import {
	type ToolTargets,
	useToolTargets,
} from "@/components/tool-items/use-tool-targets";
import { toast } from "@/lib/toast";

import { CustomPaintEditor } from "./custom-paint-editor";
import { applyPaint } from "./paint-api";
import { type CanLook, shownWords, takesPaint } from "./paint-look";
import { PaintPreview } from "./paint-preview";
import { PaintSwatch } from "./paint-swatch";
import { PaintTintPreview } from "./paint-tint-preview";

type Kind = "backbling" | "tag" | "title" | "trail";

/** The kinds of item a can paints, in the order of the buttons. */
const KINDS: readonly { kind: Kind; label: string; type: string }[] = [
	{ kind: "tag", label: "Name tags", type: "Name Tag" },
	{ kind: "title", label: "Titles", type: TITLE_ITEM_TYPE },
	{ kind: "trail", label: "Trails", type: "Trail" },
	{ kind: "backbling", label: "Backblings", type: "Backbling" },
];
const isKind = (value: unknown): value is Kind =>
	KINDS.some(({ kind }) => kind === value);

/** The owned copies of each kind. */
function usePaintTargets(open: boolean): Record<Kind, ToolTargets> {
	const read = { enabled: open, fits: takesPaint };
	return {
		backbling: useToolTargets({ category: "Backbling", ...read }),
		tag: useToolTargets({ category: "Name Tag", ...read }),
		title: useToolTargets({ category: TITLE_ITEM_TYPE, ...read }),
		trail: useToolTargets({ category: "Trail", ...read }),
	};
}

const ON =
	"bg-tint aria-pressed:bg-brand aria-pressed:text-brand-foreground aria-pressed:hover:bg-brand";

/** The kinds of item, and the copies of that kind to pick from. */
function TargetList({
	kind,
	onKind,
	targets,
	target,
	onPick,
	spec,
}: {
	kind: Kind;
	onKind: (kind: Kind) => void;
	targets: Record<Kind, ToolTargets>;
	target: InventoryRow | null;
	onPick: (id: string) => void;
	spec: string;
}) {
	const words = KINDS.find((one) => one.kind === kind)?.label ?? "";
	return (
		<div className="grid gap-2">
			<ToggleGroup
				aria-label="What to paint"
				className="flex-wrap"
				onValueChange={(next) => {
					if (isKind(next[0])) {
						onKind(next[0]);
					}
				}}
				size="sm"
				value={[kind]}
			>
				{KINDS.map(({ kind: value, label }) => {
					const { data } = targets[value];
					return (
						<ToggleGroupItem className={ON} key={value} value={value}>
							{label}
							{data ? ` (${data.length})` : ""}
						</ToggleGroupItem>
					);
				})}
			</ToggleGroup>
			<ToolTargetList
				markOf={(row) =>
					row.paint ? (
						<>
							<PaintSwatch className="size-3" spec={row.paint.spec} />
							<span className="truncate">{paintName(row.paint)}</span>
						</>
					) : null
				}
				onPick={onPick}
				query={targets[kind]}
				// The chosen one wears the can's paint, so the pick shows at a glance.
				specOf={(row, active) => (active && spec) || shownColourSpec(row)}
				target={target}
				words={words.toLowerCase()}
			/>
		</div>
	);
}

/** The picked copy, now and painted. */
function Preview({ row, spec }: { row: InventoryRow; spec: string }) {
	if (isTintedItemType(row.type)) {
		return <PaintTintPreview row={row} spec={spec} />;
	}
	return (
		<PaintPreview
			after={spec}
			before={shownColourSpec(row)}
			type={row.type}
			words={shownWords(row.name)}
		/>
	);
}

/**
 * Using a Paint Can (#1357): pick one of your name tags, titles, trails or
 * backblings, see it painted (words in the game's chat beside your name, a
 * trail or backbling as its tinted picture, #309), and paint it. The Custom
 * Paint Can first takes its colour or gradient (CustomPaintEditor). On a
 * phone the window is the bottom drawer every dialog is, and scrolls.
 */
export function PaintPicker({
	can,
	look,
	open,
	onOpenChange,
	onDone,
}: {
	/** The Paint Can copy being used. */
	can: InventoryRow;
	look: CanLook;
	open: boolean;
	onOpenChange: (open: boolean) => void;
	/** After the paint went on (the can is gone). */
	onDone?: () => void;
}) {
	const custom = look.key === CUSTOM_PAINT_KEY;
	const [chosenKind, setKind] = useState<Kind | null>(null);
	const [chosenId, setChosenId] = useState<string | null>(null);
	const [customSpec, setCustomSpec] = useState(DEFAULT_CUSTOM_SPEC);
	const itemsGone = useInvalidateWithout();
	const refused = useActionError();
	const shopItem = useItemView();
	const change = (next: boolean) => {
		if (!next) {
			shopItem.close();
		}
		onOpenChange(next);
	};
	const targets = usePaintTargets(open);
	// Open on the first kind they own something of.
	const owned = KINDS.find(({ kind: one }) => targets[one].data?.length !== 0);
	const kind: Kind = chosenKind ?? owned?.kind ?? "tag";
	const rows = targets[kind].data ?? [];
	// The first one, until they pick: a pick that is gone is not swapped for another.
	const target =
		(chosenId ? rows.find((row) => row.id === chosenId) : rows[0]) ?? null;
	const spec = custom ? (parsePaintSpec(customSpec) ?? "") : look.spec;
	const name = custom ? paintName({ key: look.key, spec }) : look.name;

	const paint = useMutation({
		mutationFn: (row: InventoryRow) =>
			applyPaint(row.id, can.id, custom ? spec : undefined),
		onError: (error, row) => {
			setChosenId(row.id);
			return refused(error);
		},
		onSuccess: (_, row) => {
			toast.success(`${shownWords(row.name)} is painted ${name}.`);
			onOpenChange(false);
			onDone?.();
			itemsGone(can.id);
		},
	});

	return (
		<Dialog onOpenChange={change} open={open}>
			<DialogContent className={cn("sm:max-w-lg", shopItem.contentClass)}>
				{shopItem.opened ? null : (
					<DialogHeader>
						<DialogTitle className="flex items-center gap-2">
							<PaintSwatch className="size-5" spec={look.spec} />
							{custom ? "Custom Paint Can" : `Paint: ${look.name}`}
						</DialogTitle>
						<DialogDescription>
							Recolours one {PAINTABLE_WORDS} of yours, on the site and in game.
							Painting again changes the colour; you can take the paint off any
							time. The can is used up.
						</DialogDescription>
					</DialogHeader>
				)}
				{custom ? (
					<CustomPaintEditor onChange={setCustomSpec} value={customSpec} />
				) : null}
				{target && spec ? <Preview row={target} spec={spec} /> : null}
				{owned ? (
					<TargetList
						kind={kind}
						onKind={(next) => {
							setKind(next);
							setChosenId(null);
						}}
						onPick={setChosenId}
						spec={spec}
						target={target}
						targets={targets}
					/>
				) : (
					<NameTagShelf
						note="Press a name tag to see it and buy it here, then paint it. Your Paint Can stays in your backpack until you do."
						onOpen={shopItem.open}
						title={`You do not own a ${PAINTABLE_WORDS} to paint yet.`}
					/>
				)}
				{shopItem.view}
				<DialogFooter className="sm:items-center">
					{target?.paint ? (
						<p className="text-muted-foreground text-xs sm:mr-auto">
							Replaces its {paintName(target.paint)} paint.
						</p>
					) : null}
					<Button onClick={() => change(false)} variant="outline">
						Cancel
					</Button>
					<Button
						busy={paint.isPending}
						disabled={!(target && spec)}
						onClick={() => (target ? paint.mutate(target) : undefined)}
					>
						<PaintbrushIcon />
						{paint.isPending ? "Painting…" : "Apply paint"}
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
