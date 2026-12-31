"use client";

import type { InventoryRow } from "@hype/contracts/inventory";
import { strangeLine } from "@hype/contracts/strange";
import {
	STRANGE_TOOLS,
	type StrangeToolKind,
} from "@hype/contracts/strange-tools";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { useMutation } from "@tanstack/react-query";
import { SwordsIcon } from "lucide-react";
import { useState } from "react";

import {
	useActionError,
	useInvalidateWithout,
} from "@/components/inventory/hooks";
import { ItemFullName } from "@/components/inventory/item-full-name";
import { ItemTile } from "@/components/items/item-tile";
import { ItemPicker } from "@/components/items/picker/item-picker";
import { useOwnedCopies } from "@/components/tool-items/use-owned-copies";
import { toast } from "@/lib/toast";

import { makeStrange, moveStrangeKills } from "./strange-api";
import { STRANGE_WORDS } from "./strange-words";

/** A picked copy as it will be, with its new count. */
function PickedCopy({
	item,
	kills,
	label,
	onChange,
}: {
	item: InventoryRow;
	kills: number;
	/** "From", "To", or what happens to it. */
	label: string;
	/** Pick another one instead. */
	onChange?: () => void;
}) {
	const shown = { ...item, strange: { kills } };
	return (
		<div className="flex items-center gap-3 rounded-lg bg-tint p-3">
			<ItemTile item={shown} size="sm" />
			<div className="min-w-0 flex-1">
				<p className="text-muted-foreground text-xs">{label}</p>
				<p className="break-words font-semibold text-sm">
					<ItemFullName item={shown} />
				</p>
				<p className="text-muted-foreground text-xs tabular-nums">
					{strangeLine(shown.strange)}
				</p>
			</div>
			{onChange ? (
				<Button onClick={onChange} size="sm" variant="ghost">
					Change
				</Button>
			) : null}
		</div>
	);
}

/** Can `item` be picked now: a target of the tool, or first a copy with kills. */
function pickable(
	kind: StrangeToolKind,
	item: InventoryRow,
	from: InventoryRow | null
): boolean {
	if (kind === "strangifier") {
		return !item.strange;
	}
	return from
		? Boolean(item.strange) &&
				item.itemId === from.itemId &&
				item.id !== from.id
		: (item.strange?.kills ?? 0) > 0;
}

const hintOf = (kind: StrangeToolKind, from: InventoryRow | null): string => {
	if (kind === "strangifier") {
		return "Pick the item that becomes Strange.";
	}
	return from
		? "Now pick the copy that gets the kills."
		: "Pick the copy whose kills you want to move.";
};

/**
 * Using a Strangifier or a Strange Count Transfer Tool (#1358): pick the item
 * (for the transfer first the copy with the kills), see what it becomes and
 * confirm. On a phone the window is the bottom drawer every dialog is.
 */
export function StrangePicker({
	kind,
	tool,
	open,
	onOpenChange,
	onDone,
}: {
	kind: StrangeToolKind;
	/** The tool copy being used. */
	tool: InventoryRow;
	open: boolean;
	onOpenChange: (open: boolean) => void;
	/** After the change (the tool is gone). */
	onDone?: () => void;
}) {
	const words = STRANGE_WORDS[kind];
	const [search, setSearch] = useState("");
	const [from, setFrom] = useState<InventoryRow | null>(null);
	const [target, setTarget] = useState<InventoryRow | null>(null);
	const itemsGone = useInvalidateWithout();
	const refused = useActionError(() => {
		setFrom(null);
		setTarget(null);
	});
	const items = useOwnedCopies(open, search, "strange");
	const picksFrom = kind === "transfer" && from === null;

	const save = useMutation({
		mutationFn: (row: InventoryRow) =>
			from
				? moveStrangeKills(row.id, from.id, tool.id)
				: makeStrange(row.id, tool.id),
		onError: refused,
		onSuccess: ({ message }) => {
			toast.success(message);
			onOpenChange(false);
			onDone?.();
			itemsGone(tool.id);
		},
	});

	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent className="sm:max-w-2xl">
				<DialogHeader>
					<DialogTitle className="flex items-center gap-2">
						<SwordsIcon aria-hidden className="size-5" />
						{STRANGE_TOOLS[kind].type}
					</DialogTitle>
					<DialogDescription>{words.card}</DialogDescription>
				</DialogHeader>
				{from ? (
					<PickedCopy
						item={from}
						kills={target ? 0 : (from.strange?.kills ?? 0)}
						label="From"
						onChange={() => {
							setFrom(null);
							setTarget(null);
						}}
					/>
				) : null}
				{target ? (
					<PickedCopy
						item={target}
						kills={(target.strange?.kills ?? 0) + (from?.strange?.kills ?? 0)}
						label={from ? "To" : "Becomes"}
					/>
				) : (
					<p className="text-muted-foreground text-sm" role="status">
						{hintOf(kind, from)}
					</p>
				)}
				<ItemPicker
					className="h-80"
					defaultSort="newest"
					empty={
						<p className="text-muted-foreground text-sm">
							{from
								? "You have no other Strange copy of this item. Use a Strangifier on one first."
								: words.empty}
						</p>
					}
					error={items.error}
					items={items.data?.filter((item) => pickable(kind, item, from))}
					loading={items.isPending}
					onRetry={() => items.refetch()}
					onSearch={setSearch}
					onToggle={picksFrom ? setFrom : setTarget}
					picked={target ? [target.id] : []}
				/>
				<DialogFooter>
					<Button onClick={() => onOpenChange(false)} variant="outline">
						Cancel
					</Button>
					<Button
						busy={save.isPending}
						disabled={target === null}
						onClick={() => (target ? save.mutate(target) : undefined)}
					>
						<SwordsIcon />
						{save.isPending ? words.busy : words.button}
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
