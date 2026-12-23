"use client";

import type { InventoryRow } from "@hype/contracts/inventory";
import {
	CUSTOM_PAINT_KEY,
	DEFAULT_CUSTOM_SPEC,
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
import { Skeleton } from "@hype/ui/components/skeleton";
import { ToggleGroup, ToggleGroupItem } from "@hype/ui/components/toggle-group";
import { useMutation, useQuery } from "@tanstack/react-query";
import { PaintbrushIcon } from "lucide-react";
import { useState } from "react";
import { useItemDialog } from "@/components/commerce/use-item-dialog";
import {
	INVENTORY_KEY,
	toastError,
	useInvalidateInventory,
} from "@/components/inventory/hooks";
import { NameTagShelf } from "@/components/name-tags/name-tag-shelf";
import { api } from "@/lib/api-client";
import { toast } from "@/lib/toast";

import { CustomPaintEditor } from "./custom-paint-editor";
import { applyPaint } from "./paint-api";
import { type CanLook, shownWords, takesPaint } from "./paint-look";
import { PaintPreview } from "./paint-preview";
import { PaintSwatch } from "./paint-swatch";
import { PaintTargetRow } from "./paint-target-row";

type Kind = "tag" | "title";

const CATEGORY: Record<Kind, string> = {
	tag: "Name Tag",
	title: TITLE_ITEM_TYPE,
};

const ON =
	"bg-tint aria-pressed:bg-brand aria-pressed:text-brand-foreground aria-pressed:hover:bg-brand";

/** The owned copies of one kind a can is used on (one row per copy). */
function useTargets(kind: Kind, enabled: boolean) {
	return useQuery({
		enabled,
		queryFn: () =>
			api.get<{ items: InventoryRow[] }>("/api/inventory/loadout/options", {
				category: CATEGORY[kind],
			}),
		queryKey: [...INVENTORY_KEY, "loadout-options", CATEGORY[kind]],
		select: (data) =>
			data.items.filter((row) => takesPaint(row.type) && !row.wrap),
	});
}

/** The loading, failed and empty states of one kind's list. */
function ListState({
	kind,
	query,
}: {
	kind: Kind;
	query: ReturnType<typeof useTargets>;
}) {
	const words = kind === "tag" ? "name tags" : "titles";
	if (query.isPending) {
		return Array.from({ length: 3 }, (_, i) => (
			// biome-ignore lint/suspicious/noArrayIndexKey: static skeleton
			<Skeleton className="h-14 w-full" key={i} />
		));
	}
	if (query.isError) {
		return (
			<p className="px-1 py-2 text-destructive text-sm">
				Your {words} did not load.{" "}
				<button
					className="underline underline-offset-2"
					onClick={() => query.refetch()}
					type="button"
				>
					Try again
				</button>
			</p>
		);
	}
	if (query.data?.length === 0) {
		return (
			<p className="px-1 py-2 text-muted-foreground text-sm">
				You own no {words}.
			</p>
		);
	}
	return null;
}

/** Name tags or titles, and the copies of that kind to pick from. */
function TargetList({
	kind,
	onKind,
	tags,
	titles,
	target,
	onPick,
	spec,
}: {
	kind: Kind;
	onKind: (kind: Kind) => void;
	tags: ReturnType<typeof useTargets>;
	titles: ReturnType<typeof useTargets>;
	target: InventoryRow | null;
	onPick: (id: string) => void;
	spec: string;
}) {
	const query = kind === "tag" ? tags : titles;
	return (
		<div className="grid gap-2">
			<ToggleGroup
				aria-label="What to paint"
				onValueChange={(next) => {
					if (next[0] === "tag" || next[0] === "title") {
						onKind(next[0]);
					}
				}}
				size="sm"
				value={[kind]}
			>
				<ToggleGroupItem className={ON} value="tag">
					Name tags{tags.data ? ` (${tags.data.length})` : ""}
				</ToggleGroupItem>
				<ToggleGroupItem className={ON} value="title">
					Titles{titles.data ? ` (${titles.data.length})` : ""}
				</ToggleGroupItem>
			</ToggleGroup>
			<fieldset
				aria-label={kind === "tag" ? "Your name tags" : "Your titles"}
				className="m-0 grid max-h-64 min-w-0 gap-1 overflow-y-auto overscroll-contain rounded-lg border-0 p-0 max-sm:max-h-none"
			>
				<ListState kind={kind} query={query} />
				{query.data?.map((row) => (
					<PaintTargetRow
						active={row.id === target?.id}
						key={row.id}
						onPick={() => onPick(row.id)}
						row={row}
						spec={spec}
					/>
				))}
			</fieldset>
		</div>
	);
}

/**
 * Using a Paint Can (#1357): pick one of your name tags or titles, see it
 * painted in the game's chat beside your name, and paint it. The Custom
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
	const [chosenKind, setKind] = useState<Kind>("tag");
	const [chosenId, setChosenId] = useState<string | null>(null);
	const [customSpec, setCustomSpec] = useState(DEFAULT_CUSTOM_SPEC);
	const invalidate = useInvalidateInventory();
	const shopItem = useItemDialog();
	const tags = useTargets("tag", open);
	const titles = useTargets("title", open);

	const noTags = tags.data?.length === 0;
	const noTitles = titles.data?.length === 0;
	// Open on the kind they own: titles only when they own no name tag.
	const kind: Kind =
		chosenKind === "tag" && noTags && !noTitles ? "title" : chosenKind;
	const rows = (kind === "tag" ? tags.data : titles.data) ?? [];
	const target = rows.find((row) => row.id === chosenId) ?? rows[0] ?? null;
	const spec = custom ? (parsePaintSpec(customSpec) ?? "") : look.spec;
	const name = custom ? paintName({ key: look.key, spec }) : look.name;

	const paint = useMutation({
		mutationFn: (row: InventoryRow) =>
			applyPaint(row.id, can.id, custom ? spec : undefined),
		onError: toastError,
		onSuccess: async (_, row) => {
			toast.success(`${shownWords(row.name)} is painted ${name}.`);
			onOpenChange(false);
			onDone?.();
			await invalidate();
		},
	});

	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent className="sm:max-w-lg">
				<DialogHeader>
					<DialogTitle className="flex items-center gap-2">
						<PaintSwatch className="size-5" spec={look.spec} />
						{custom ? "Custom Paint Can" : `Paint: ${look.name}`}
					</DialogTitle>
					<DialogDescription>
						Recolours one of your name tags or titles, in chat, on your profile
						and in game. Painting again changes the colour; you can take the
						paint off any time. The can is used up.
					</DialogDescription>
				</DialogHeader>
				{custom ? (
					<CustomPaintEditor onChange={setCustomSpec} value={customSpec} />
				) : null}
				{target && spec ? (
					<PaintPreview
						after={spec}
						before={shownColourSpec(target)}
						type={target.type}
						words={shownWords(target.name)}
					/>
				) : null}
				{noTags && noTitles ? (
					<NameTagShelf
						note="Press a name tag to see it and buy it here, then paint it. Your Paint Can stays in your backpack until you do."
						onOpen={shopItem.open}
						title="You do not own a name tag or title to paint yet."
					/>
				) : (
					<TargetList
						kind={kind}
						onKind={(next) => {
							setKind(next);
							setChosenId(null);
						}}
						onPick={setChosenId}
						spec={spec}
						tags={tags}
						target={target}
						titles={titles}
					/>
				)}
				{shopItem.layer}
				<DialogFooter className="sm:items-center">
					{target?.paint ? (
						<p className="text-muted-foreground text-xs sm:mr-auto">
							Replaces its {paintName(target.paint)} paint.
						</p>
					) : null}
					<Button onClick={() => onOpenChange(false)} variant="outline">
						Cancel
					</Button>
					<Button
						disabled={!(target && spec) || paint.isPending}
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
