"use client";

// The owner's own text of a blank text item (Hud Title, Join, Join Team and
// Leave Message, Death Card, Spectator and Dead Tag): shown in the inspect
// dialog of an owned copy. The same checks as the server run while typing
// (@hype/contracts/item-effect-functions); the server checks again and
// decides (PUT /api/inventory/items/:id/text).
import {
	effectTextMessage,
	effectTextProblem,
} from "@hype/contracts/item-effect-functions";
import type { ItemEffectSpec } from "@hype/contracts/item-effects";
import { normalizeItemText, textLength } from "@hype/contracts/item-text-rules";
import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { Label } from "@hype/ui/components/label";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useId, useState } from "react";
import { effectItemOf } from "@/components/items/effect-art";
import { EffectPreview } from "@/components/items/effect-preview";
import { api } from "@/lib/api-client";
import { toast } from "@/lib/toast";
import { INVENTORY_KEY, toastError, useInvalidateInventory } from "./hooks";

interface ItemTextView {
	editable: boolean;
	function: string;
	itemId: string;
	text: string | null;
}

const PLACEHOLDER_HINT: Record<string, string> = {
	"Join Team Message": "Use {name} for your name and {team} for the team.",
	"Join Message": "Use {name} for your name.",
	"Leave Message": "Use {name} for your name.",
};

const textPath = (inventoryId: string) =>
	`/api/inventory/items/${inventoryId}/text`;
const textKey = (inventoryId: string) =>
	[...INVENTORY_KEY, "item-text", inventoryId] as const;

/**
 * How a text item shows in game and, on an owned blank copy, the editor of
 * the owner's text. Nothing for other items.
 */
export function ItemEffectPanel({
	item,
	owned,
}: {
	item: { function: string; id: string; type: string };
	owned: boolean;
}) {
	const effect = effectItemOf({ fn: item.function, type: item.type });
	const blank = Boolean(effect && effect.text === "" && effect.spec.personal);
	const query = useQuery({
		enabled: owned && blank,
		queryFn: () => api.get<ItemTextView>(textPath(item.id)),
		queryKey: textKey(item.id),
	});
	if (!effect) {
		return null;
	}
	return (
		<>
			<EffectPreview
				item={{ fn: query.data?.function || item.function, type: item.type }}
			/>
			{query.data?.editable ? (
				<ItemTextEditor
					inventoryId={item.id}
					saved={query.data.text}
					spec={effect.spec}
				/>
			) : null}
		</>
	);
}

function ItemTextEditor({
	inventoryId,
	saved,
	spec,
}: {
	inventoryId: string;
	saved: string | null;
	spec: ItemEffectSpec;
}) {
	const inputId = useId();
	const invalidate = useInvalidateInventory();
	const path = textPath(inventoryId);
	const [draft, setDraft] = useState(saved ?? "");
	useEffect(() => {
		setDraft(saved ?? "");
	}, [saved]);

	const save = useMutation({
		mutationFn: (value: string | null) =>
			value === null
				? api.delete<ItemTextView>(path)
				: api.put<ItemTextView>(path, { text: value }),
		onError: toastError,
		onSuccess: async (view) => {
			toast.success(view.text ? "Your text is saved" : "Your text is removed");
			await invalidate();
		},
	});

	const text = normalizeItemText(draft);
	const problem = text === "" ? null : effectTextProblem(spec, text);
	const unchanged = text === (saved ?? "");
	return (
		<form
			className="space-y-2 rounded-lg bg-muted/60 p-3"
			onSubmit={(event) => {
				event.preventDefault();
				if (!problem && text !== "" && !unchanged) {
					save.mutate(text);
				}
			}}
		>
			<Label htmlFor={inputId}>Your text</Label>
			<Input
				aria-describedby={`${inputId}-hint`}
				aria-invalid={problem ? true : undefined}
				id={inputId}
				maxLength={spec.maxLength * 2}
				onChange={(event) => setDraft(event.target.value)}
				placeholder={
					spec.required.includes("name") ? "{name} is here!" : "Write it here"
				}
				value={draft}
			/>
			<p
				className={
					problem ? "text-destructive text-xs" : "text-muted-foreground text-xs"
				}
				id={`${inputId}-hint`}
			>
				{problem
					? effectTextMessage(spec, problem)
					: `${textLength(text)} of ${spec.maxLength} characters. ${PLACEHOLDER_HINT[spec.type] ?? "Plain text only."}`}
			</p>
			<div className="flex gap-2">
				<Button
					disabled={
						Boolean(problem) || text === "" || unchanged || save.isPending
					}
					size="sm"
					type="submit"
				>
					Save
				</Button>
				{saved ? (
					<Button
						disabled={save.isPending}
						onClick={() => save.mutate(null)}
						size="sm"
						type="button"
						variant="ghost"
					>
						Remove my text
					</Button>
				) : null}
			</div>
		</form>
	);
}
