"use client";

// The reward items of a challenge or a pack: the items picked so far with a
// quantity each, and the site's shared item picker (#937) to add more. The
// picker searches the store on the server (3+ letters). The server leaves
// out Titanium, and gift cards, Titan+ passes and EXP packs for non-root
// staff.

import type { RewardItemOption } from "@hype/contracts/challenges";
import { plainText } from "@hype/contracts/colour-codes";
import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { useQuery } from "@tanstack/react-query";
import { PlusIcon, XIcon } from "lucide-react";
import { useMemo, useState } from "react";

import { ItemImg, itemFrame } from "@/components/items/item-image";
import { ItemPickerDialog } from "@/components/items/picker/item-picker";
import { fromBasic } from "@/components/items/preview/preview-from";
import { ColouredText } from "@/components/name-tags/coloured-text";
import { api } from "@/lib/api-client";

export interface PickedReward {
	item: RewardItemOption;
	quantity: number;
}

/** The store search answers from this many letters on. */
const MIN_SEARCH = 3;
/** The most items one store search returns (the server's cap). */
const MAX_RESULTS = 50;

const NONE: RewardItemOption[] = [];

/** What the search found, said under the search box. */
function searchNote(
	search: string,
	found: RewardItemOption[] | undefined
): string {
	if (search.length < MIN_SEARCH) {
		return `Type at least ${MIN_SEARCH} letters to search the store.`;
	}
	if (!found) {
		return "";
	}
	if (found.length === 0) {
		return "No reward item matches.";
	}
	return found.length >= MAX_RESULTS
		? `Showing the first ${MAX_RESULTS} matches. Type more of the name.`
		: "";
}

/** Picked rewards stay listed (to take them out again) next to the results. */
function withPicked(
	value: PickedReward[],
	found: RewardItemOption[]
): RewardItemOption[] {
	const ids = new Set(found.map((item) => item.id));
	return [
		...value.map((reward) => reward.item).filter((item) => !ids.has(item.id)),
		...found,
	];
}

/** One picked item with its quantity (also in the contract designer, #1496). */
export function RewardRow({
	reward,
	maxQuantity,
	note,
	onQuantity,
	onRemove,
}: {
	reward: PickedReward;
	maxQuantity: number;
	/** A line under the name (how many the author has). */
	note?: string | null;
	onQuantity: (quantity: number) => void;
	onRemove: () => void;
}) {
	const { item } = reward;
	const name = plainText(item.name);
	return (
		<li className="flex items-center gap-2 rounded-lg bg-tint p-1.5">
			<span
				className="item-frame flex size-9 shrink-0 items-center justify-center bg-background"
				{...itemFrame(item.quality)}
			>
				<ItemImg
					alt={name}
					className="p-1"
					iconClassName="size-4"
					image={item.image}
					preview={fromBasic(item)}
					quality={item.quality}
					size={36}
				/>
			</span>
			<span className="min-w-0 flex-1 text-sm">
				<span className="line-clamp-2 leading-snug">
					<ColouredText text={item.name} />
					<span className="text-muted-foreground"> {item.quality}</span>
				</span>
				{note ? (
					<span className="block text-muted-foreground text-xs">{note}</span>
				) : null}
			</span>
			<Input
				aria-label={`Quantity of ${name}`}
				className="w-20 tabular-nums sm:w-28"
				max={maxQuantity}
				min={1}
				onChange={(e) =>
					onQuantity(
						Math.min(maxQuantity, Math.max(1, Number(e.target.value) || 1))
					)
				}
				type="number"
				value={reward.quantity}
			/>
			<Button
				aria-label={`Remove ${name}`}
				onClick={onRemove}
				size="icon-sm"
				type="button"
				variant="ghost"
			>
				<XIcon />
			</Button>
		</li>
	);
}

/** Store items as rewards, each once, with a quantity per item. */
export function RewardItems({
	value,
	onChange,
	maxQuantity = 1_000_000,
}: {
	maxQuantity?: number;
	onChange: (value: PickedReward[]) => void;
	value: PickedReward[];
}) {
	const [open, setOpen] = useState(false);
	const [q, setQ] = useState("");
	const searching = q.length >= MIN_SEARCH;
	const search = useQuery({
		enabled: searching,
		queryFn: () =>
			api.get<{ items: RewardItemOption[] }>("/api/challenges/factory/items", {
				q,
			}),
		queryKey: ["challenges", "factory", "items", q],
		staleTime: 60_000,
	});
	const found = searching ? search.data?.items : NONE;
	const items = useMemo(
		() => (found ? withPicked(value, found) : undefined),
		[value, found]
	);
	const picked = useMemo(() => value.map((reward) => reward.item.id), [value]);
	const toggle = (item: RewardItemOption) =>
		onChange(
			picked.includes(item.id)
				? value.filter((reward) => reward.item.id !== item.id)
				: [...value, { item, quantity: 1 }]
		);
	const note = searchNote(q, found);
	const listed = (items?.length ?? 0) > 0;
	return (
		<div className="space-y-2">
			{value.length > 0 ? (
				<ul className="space-y-1.5">
					{value.map((reward) => (
						<RewardRow
							key={reward.item.id}
							maxQuantity={maxQuantity}
							onQuantity={(quantity) =>
								onChange(
									value.map((r) =>
										r.item.id === reward.item.id ? { ...r, quantity } : r
									)
								)
							}
							onRemove={() =>
								onChange(value.filter((r) => r.item.id !== reward.item.id))
							}
							reward={reward}
						/>
					))}
				</ul>
			) : null}
			<Button onClick={() => setOpen(true)} type="button" variant="secondary">
				<PlusIcon aria-hidden="true" />
				{value.length > 0 ? "Change reward items" : "Add reward items"}
			</Button>
			<ItemPickerDialog
				defaultSort="name"
				description="Search the store by name. Tap an item to add it or take it out."
				empty={
					<p className="text-muted-foreground text-sm">
						{note || "No reward item matches."}
					</p>
				}
				error={search.error}
				footer={`${value.length} picked`}
				items={items}
				loading={searching && search.isPending}
				onOpenChange={setOpen}
				onRetry={() => search.refetch()}
				onSearch={setQ}
				onToggle={toggle}
				open={open}
				picked={picked}
				title="Reward items"
				toolbar={
					note && listed ? (
						<p className="text-muted-foreground text-xs" role="status">
							{note}
						</p>
					) : null
				}
			/>
		</div>
	);
}
