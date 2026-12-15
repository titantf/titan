"use client";

import { plainText } from "@hype/contracts/colour-codes";
import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { useQuery } from "@tanstack/react-query";
import { XIcon } from "lucide-react";
import { useDeferredValue, useState } from "react";
import { ItemImg } from "@/components/items/item-image";
import { fromBasic } from "@/components/items/preview/preview-from";
import { ColouredText } from "@/components/name-tags/coloured-text";

import { api } from "@/lib/api-client";

import type { RewardItemOption } from "../types";

export interface PickedReward {
	item: RewardItemOption;
	quantity: number;
}

/**
 * Search store items (min 3 chars, no Titanium; no gift cards / Titan+
 * passes / EXP packs for non-root staff) and set a quantity per item.
 */
export function RewardPicker({
	value,
	onChange,
	maxQuantity = 1_000_000,
}: {
	maxQuantity?: number;
	onChange: (value: PickedReward[]) => void;
	value: PickedReward[];
}) {
	const [query, setQuery] = useState("");
	const deferred = useDeferredValue(query.trim());
	const search = useQuery({
		enabled: deferred.length >= 3,
		queryFn: () =>
			api.get<{ items: RewardItemOption[] }>("/api/challenges/factory/items", {
				q: deferred,
			}),
		queryKey: ["challenges", "factory", "items", deferred],
		staleTime: 60_000,
	});
	const picked = new Set(value.map((v) => v.item.id));
	const results = (search.data?.items ?? []).filter((i) => !picked.has(i.id));

	return (
		<div className="space-y-2">
			<Input
				aria-label="Search reward items"
				onChange={(e) => setQuery(e.target.value)}
				placeholder="Search items (3+ characters)…"
				value={query}
			/>
			{deferred.length >= 3 && results.length > 0 ? (
				<ul className="max-h-48 overflow-y-auto rounded-md border">
					{results.map((item) => (
						<li key={item.id}>
							<button
								className="flex w-full items-center gap-2 px-2 py-1.5 text-left text-sm hover:bg-muted"
								onClick={() => onChange([...value, { item, quantity: 1 }])}
								type="button"
							>
								<span className="flex size-6 shrink-0 items-center justify-center">
									<ItemImg
										alt=""
										image={item.image}
										preview={fromBasic(item)}
										size={24}
									/>
								</span>
								<span className="flex-1 truncate">
									<ColouredText text={item.name} />
								</span>
								<span className="text-muted-foreground text-xs">
									{item.quality} · {item.type}
								</span>
							</button>
						</li>
					))}
				</ul>
			) : null}
			{value.length > 0 ? (
				<ul className="space-y-1.5">
					{value.map((reward, index) => (
						<li className="flex items-center gap-2" key={reward.item.id}>
							<span className="flex-1 truncate text-sm">
								{reward.item.quality} <ColouredText text={reward.item.name} />
							</span>
							<Input
								aria-label={`Quantity of ${plainText(reward.item.name)}`}
								className="w-28"
								max={maxQuantity}
								min={1}
								onChange={(e) => {
									const next = [...value];
									next[index] = {
										...reward,
										quantity: Math.min(
											maxQuantity,
											Math.max(1, Number(e.target.value) || 1)
										),
									};
									onChange(next);
								}}
								type="number"
								value={reward.quantity}
							/>
							<Button
								aria-label="Remove"
								onClick={() => onChange(value.filter((_, i) => i !== index))}
								size="icon-sm"
								variant="ghost"
							>
								<XIcon />
							</Button>
						</li>
					))}
				</ul>
			) : null}
		</div>
	);
}
