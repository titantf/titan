"use client";

import type { InventoryRow } from "@hype/contracts/inventory";
import { itemTagProblem } from "@hype/contracts/item-tag-rules";
import {
	ITEM_TAGS,
	type ItemTagKind,
	quoted,
	realNameLine,
} from "@hype/contracts/item-tags";
import { normalizeItemText, textLength } from "@hype/contracts/item-text-rules";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { Input } from "@hype/ui/components/input";
import { Label } from "@hype/ui/components/label";
import { useMutation } from "@tanstack/react-query";
import { PenLineIcon } from "lucide-react";
import { useId, useState } from "react";

import {
	useActionError,
	useInvalidateWithout,
} from "@/components/inventory/hooks";
import { ItemFullName } from "@/components/inventory/item-full-name";
import { ItemTile } from "@/components/items/item-tile";
import { ItemPicker } from "@/components/items/picker/item-picker";
import { useOwnedCopies } from "@/components/tool-items/use-owned-copies";
import { toast } from "@/lib/toast";

import { writeItemTag } from "./item-tag-api";
import { ITEM_TAG_WORDS } from "./item-tag-words";

/** The picked item with the text on it, as everyone will see it. */
function TaggedItem({ item }: { item: InventoryRow }) {
	return (
		<div className="flex items-center gap-3 rounded-lg bg-tint p-3">
			<ItemTile item={item} size="sm" />
			<div className="min-w-0 flex-1">
				<p className="break-words font-semibold text-sm">
					<ItemFullName item={item} />
				</p>
				{item.customName ? (
					<p className="text-muted-foreground text-xs">
						{realNameLine(item.name)}
					</p>
				) : null}
				{item.customText ? (
					<p className="break-words text-muted-foreground text-xs">
						{quoted(item.customText)}
					</p>
				) : null}
			</div>
		</div>
	);
}

/**
 * Using a Naming Tag or a Description Tag (#1358): write the text, pick one of
 * your items, see it on the item and confirm. On a phone the window is the
 * bottom drawer every dialog is, and scrolls.
 */
export function ItemTagPicker({
	kind,
	tool,
	open,
	onOpenChange,
	onDone,
}: {
	kind: ItemTagKind;
	/** The tag copy being used. */
	tool: InventoryRow;
	open: boolean;
	onOpenChange: (open: boolean) => void;
	/** After the text was written (the tool is gone). */
	onDone?: () => void;
}) {
	const { field, maxLength, type } = ITEM_TAGS[kind];
	const words = ITEM_TAG_WORDS[kind];
	const inputId = useId();
	const [typed, setTyped] = useState("");
	const [search, setSearch] = useState("");
	const [target, setTarget] = useState<InventoryRow | null>(null);
	const itemsGone = useInvalidateWithout();
	const refused = useActionError(() => setTarget(null));
	const items = useOwnedCopies(open, search, "tag");
	const text = normalizeItemText(typed);
	const problem = text ? itemTagProblem(kind, text) : null;
	const now = target?.[field] ?? null;
	const ready =
		target !== null && text !== "" && problem === null && text !== now;

	const save = useMutation({
		mutationFn: (row: InventoryRow) =>
			writeItemTag(kind, row.id, tool.id, text),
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
						<PenLineIcon aria-hidden className="size-5" />
						{type}
					</DialogTitle>
					<DialogDescription>{words.what}</DialogDescription>
				</DialogHeader>
				<div className="grid gap-2">
					<div className="flex items-baseline justify-between gap-3">
						<Label htmlFor={inputId}>{words.field}</Label>
						<span className="text-muted-foreground text-xs tabular-nums">
							{textLength(text)} of {maxLength}
						</span>
					</div>
					<Input
						aria-describedby={problem ? `${inputId}-problem` : undefined}
						aria-invalid={problem !== null}
						autoComplete="off"
						id={inputId}
						maxLength={maxLength}
						onChange={(event) => setTyped(event.target.value)}
						placeholder={words.placeholder}
						value={typed}
					/>
					{problem ? (
						<p
							className="text-destructive text-xs"
							id={`${inputId}-problem`}
							role="status"
						>
							{problem}
						</p>
					) : null}
				</div>
				{target ? (
					<TaggedItem
						item={{ ...target, [field]: problem ? now : text || now }}
					/>
				) : (
					<p className="text-muted-foreground text-sm">
						Pick the item to write on.
					</p>
				)}
				<ItemPicker
					className="h-80"
					defaultSort="newest"
					empty={
						<p className="text-muted-foreground text-sm">
							You have no item this tag can be used on.
						</p>
					}
					error={items.error}
					items={items.data}
					loading={items.isPending}
					onRetry={() => items.refetch()}
					onSearch={setSearch}
					onToggle={setTarget}
					picked={target ? [target.id] : []}
				/>
				<DialogFooter className="sm:items-center">
					{now ? (
						<p className="min-w-0 break-words text-muted-foreground text-xs sm:mr-auto">
							Replaces {quoted(now)}.
						</p>
					) : null}
					<Button onClick={() => onOpenChange(false)} variant="outline">
						Cancel
					</Button>
					<Button
						busy={save.isPending}
						disabled={!ready}
						onClick={() => (target ? save.mutate(target) : undefined)}
					>
						<PenLineIcon />
						{save.isPending ? "Writing…" : words.button}
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
