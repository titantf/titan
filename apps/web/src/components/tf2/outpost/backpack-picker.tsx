"use client";

// The Has side's picker: the trader's own Steam backpack, tradable items
// only. A tile is a toggle. Picking moves nothing; the board never touches
// the items themselves.

import type { OwnedItem } from "@hype/contracts/tf2-trading";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { Input } from "@hype/ui/components/input";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckIcon, RefreshCwIcon } from "lucide-react";
import { useMemo, useState } from "react";

import { RelativeTime } from "@/components/site/relative-time";
import { SkeletonOf } from "@/components/site/skullet";
import { ownBackpack } from "@/lib/tf2/trading";

import { SAMPLE_BACKPACK } from "./outpost-sample";
import { qualityColor } from "./qualities";
import { tradeError } from "./trade-errors";
import { TradeTile } from "./trade-tile";
import { OUTPOST_KEY } from "./use-trades";

const BACKPACK_KEY = [...OUTPOST_KEY, "backpack"] as const;

function matches(item: OwnedItem, words: readonly string[]): boolean {
	const name = item.name.toLowerCase();
	return words.every((word) => name.includes(word));
}

export function BackpackPicker({
	max,
	onChange,
	onOpenChange,
	open,
	picked,
}: {
	max: number;
	onChange: (next: readonly OwnedItem[]) => void;
	onOpenChange: (open: boolean) => void;
	open: boolean;
	picked: readonly OwnedItem[];
}) {
	const client = useQueryClient();
	const [search, setSearch] = useState("");
	const backpack = useQuery({
		enabled: open,
		queryFn: () => ownBackpack(),
		queryKey: BACKPACK_KEY,
		retry: false,
		staleTime: 60_000,
	});
	// Asks Steam again, not the board's copy of the last read.
	const again = useMutation({
		mutationFn: () => ownBackpack(true),
		onSuccess: (fresh) => client.setQueryData(BACKPACK_KEY, fresh),
	});
	const error = again.error ?? backpack.error;
	const tradable = useMemo(
		() => (backpack.data?.items ?? []).filter((item) => item.tradable),
		[backpack.data]
	);
	const shown = useMemo(() => {
		const words = search.toLowerCase().split(" ").filter(Boolean);
		return tradable.filter((item) => matches(item, words));
	}, [search, tradable]);
	const pickedIds = new Set(picked.map((item) => item.assetId));
	const full = picked.length >= max;
	const toggle = (item: OwnedItem) => {
		if (pickedIds.has(item.assetId)) {
			onChange(picked.filter((other) => other.assetId !== item.assetId));
		} else if (!full) {
			onChange([...picked, item]);
		}
	};

	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent className="sm:max-w-xl">
				<DialogHeader>
					<DialogTitle>Your backpack</DialogTitle>
				</DialogHeader>
				<div className="flex items-center gap-2">
					<Input
						aria-label="Search your backpack"
						className="min-w-0 flex-1"
						onChange={(event) => setSearch(event.target.value)}
						placeholder="Search items"
						type="search"
						value={search}
					/>
					<Button
						aria-label="Read the backpack from Steam again"
						disabled={again.isPending || backpack.isPending}
						onClick={() => again.mutate()}
						size="icon"
						title="Refresh from Steam"
						variant="secondary"
					>
						<RefreshCwIcon aria-hidden />
					</Button>
				</div>
				{error ? (
					<p className="bg-tint rounded-lg p-3 text-sm" role="alert">
						{tradeError(error, "Couldn't read your backpack.")}
					</p>
				) : null}
				{backpack.data?.stale ? (
					<p className="text-muted-foreground text-xs">
						Steam didn't answer. This is your backpack from{" "}
						<RelativeTime date={backpack.data.fetchedAt} />.
					</p>
				) : null}
				{backpack.data && tradable.length === 0 ? (
					<p className="bg-tint rounded-lg p-3 text-sm">
						No tradable TF2 items in your backpack.
					</p>
				) : null}
				{backpack.isPending || shown.length > 0 ? (
					<SkeletonOf
						data={backpack.isPending ? null : shown}
						label="Reading your backpack"
						sample={SAMPLE_BACKPACK}
					>
						{(items) => (
							<ul className="grid max-h-[50vh] grid-cols-5 gap-1.5 overflow-y-auto overscroll-contain p-1 sm:grid-cols-7">
								{items.map((item) => {
									const on = pickedIds.has(item.assetId);
									return (
										<li key={item.assetId}>
											<button
												aria-label={item.name}
												aria-pressed={on}
												className="focus-visible:ring-ring aria-pressed:ring-primary relative block w-full rounded-[min(16%,15px)] outline-none focus-visible:ring-3 disabled:opacity-40 aria-pressed:ring-3"
												disabled={!on && full}
												onClick={() => toggle(item)}
												title={item.name}
												type="button"
											>
												<TradeTile
													paint={item.spec.paint}
													src={item.iconUrl}
													tone={qualityColor(item.spec.quality)}
												/>
												{on ? (
													<span className="bg-primary text-primary-foreground absolute top-0.5 left-0.5 flex size-4 items-center justify-center rounded-full">
														<CheckIcon aria-hidden className="size-3" />
													</span>
												) : null}
											</button>
										</li>
									);
								})}
							</ul>
						)}
					</SkeletonOf>
				) : null}
				<DialogFooter className="items-center">
					<span className="text-muted-foreground mr-auto text-sm tabular-nums">
						{picked.length} of {max}
					</span>
					<Button onClick={() => onOpenChange(false)}>Done</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
