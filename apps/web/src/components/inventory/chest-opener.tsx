"use client";

import { CHEST_PAGE_SIZE } from "@hype/contracts/inventory";
import { Badge } from "@hype/ui/components/badge";
import { Button } from "@hype/ui/components/button";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyMedia,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { Input } from "@hype/ui/components/input";
import { useInfiniteQuery, useMutation } from "@tanstack/react-query";
import { PackageOpenIcon } from "lucide-react";
import type { FormEvent } from "react";
import { useState } from "react";
import { QueryState } from "@/components/site/query-state";
import { api } from "@/lib/api-client";
import { formatNumber } from "@/lib/format";
import { toast } from "@/lib/toast";
import type { OpeningSession } from "./chest-reel/opening-dialog";
import { OpeningDialog } from "./chest-reel/opening-dialog";
import { readSkipRoll, writeSkipRoll } from "./chest-reel/skip-roll";
import { INVENTORY_KEY, toastError, useInvalidateInventory } from "./hooks";
import { ItemGrid, ItemGridSkeleton, ItemTile } from "./item-tile";
import type { ChestPick } from "./open-chests";
import { openChests } from "./open-chests";
import type { ChestList, InventoryRow } from "./types";

/** chests.php + load_chests.php + use_chest.php, with the rolling reel. */
export function ChestOpener() {
	const invalidate = useInvalidateInventory();
	const [amount, setAmount] = useState("");
	const [session, setSession] = useState<OpeningSession | null>(null);
	const [skipRoll, setSkipRoll] = useState(readSkipRoll);

	// One page of CHEST_PAGE_SIZE at first, one more per "Show more": one
	// account can hold thousands of chests, and the whole list froze the page.
	const chests = useInfiniteQuery({
		getNextPageParam: (last: ChestList) =>
			last.page < last.pages ? last.page + 1 : undefined,
		initialPageParam: 1,
		queryFn: ({ pageParam }) =>
			api.get<ChestList>("/api/inventory/chests", {
				limit: CHEST_PAGE_SIZE,
				page: pageParam,
			}),
		queryKey: [...INVENTORY_KEY, "chests"],
	});
	const pages = chests.data?.pages ?? [];
	const items = uniqueChests(pages.flatMap((p) => p.items));
	// Unbox and "Select all" count every chest, drawn or not.
	const total = pages.at(-1)?.total ?? 0;

	const open = useMutation({
		mutationFn: (pick: ChestPick) => {
			if (skipRoll) {
				return openChests(pick, undefined);
			}
			return openChests(pick, "ids" in pick ? pick.ids[0] : items[0]?.id);
		},
		onError: toastError,
		onSuccess: async ({ all, errors, fillers }) => {
			if (all.length > 0) {
				setSession({ fillers, results: all });
			}
			if (errors.length) {
				toast.error(
					`${errors.length} ${errors.length === 1 ? "chest" : "chests"} could not be opened`,
					{ description: errors[0] }
				);
			}
			await invalidate();
		},
	});

	function unbox(event: FormEvent) {
		event.preventDefault();
		const n = Number(amount);
		if (!Number.isInteger(n) || n <= 0) {
			toast.error("Enter a whole number greater than 0.");
			return;
		}
		if (n > total) {
			toast.error(`You only have ${formatNumber(total)} chests.`);
			return;
		}
		open.mutate({ count: n });
	}

	// The next chest for "Open another": never one that was just opened (the
	// list may still be refreshing behind the dialog).
	const opened = new Set(session?.results.map((r) => r.chestId));
	const next = items.find((chest) => !opened.has(chest.id));

	return (
		<div className="space-y-4">
			<form className="flex flex-wrap items-center gap-2" onSubmit={unbox}>
				<Input
					aria-label="Number of chests to unbox"
					className="w-28"
					inputMode="numeric"
					onChange={(e) => setAmount(e.target.value)}
					placeholder="Amount"
					value={amount}
				/>
				<Button disabled={open.isPending || total === 0} type="submit">
					<PackageOpenIcon />
					Unbox
				</Button>
				<Button
					disabled={total === 0}
					onClick={() => setAmount(String(total))}
					type="button"
					variant="outline"
				>
					Select all
				</Button>
				{chests.data ? (
					<Badge className="ml-auto" variant="outline">
						{formatNumber(total)} {total === 1 ? "chest" : "chests"}
					</Badge>
				) : null}
			</form>

			<QueryState
				empty={
					<Empty className="rounded-xl bg-card">
						<EmptyHeader>
							<EmptyMedia variant="icon">
								<PackageOpenIcon />
							</EmptyMedia>
							<EmptyTitle>You do not have any chests.</EmptyTitle>
							<EmptyDescription>
								Chests drop in-game, from supply drops and events.
							</EmptyDescription>
						</EmptyHeader>
					</Empty>
				}
				error={chests.error}
				errorTitle="Couldn't load your chests"
				isEmpty={items.length === 0}
				loading={chests.isPending}
				onRetry={() => chests.refetch()}
				skeleton={<ItemGridSkeleton />}
			>
				<ItemGrid>
					{items.map((chest) => (
						<ItemTile
							disabled={open.isPending}
							item={chest}
							key={chest.id}
							onClick={() => open.mutate({ ids: [chest.id] })}
						/>
					))}
				</ItemGrid>
			</QueryState>

			{chests.hasNextPage ? (
				<div className="flex flex-col items-center gap-2">
					<p className="text-muted-foreground text-sm">
						Showing {formatNumber(items.length)} of {formatNumber(total)}{" "}
						chests. Unbox counts all of them.
					</p>
					<Button
						disabled={chests.isFetchingNextPage}
						onClick={() => chests.fetchNextPage()}
						type="button"
						variant="outline"
					>
						Show more
					</Button>
				</div>
			) : null}

			{session ? (
				<OpeningDialog
					busy={open.isPending}
					key={session.results[0]?.inventoryId}
					onClose={() => setSession(null)}
					onOpenAnother={
						next ? () => open.mutate({ ids: [next.id] }) : undefined
					}
					onSkipRollChange={(value) => {
						setSkipRoll(value);
						writeSkipRoll(value);
					}}
					session={session}
					skipRoll={skipRoll}
				/>
			) : null}
		</div>
	);
}

/** Pages fetched while the list changed can repeat a chest; draw it once. */
function uniqueChests(rows: InventoryRow[]): InventoryRow[] {
	const seen = new Set<string>();
	return rows.filter((row) => {
		if (seen.has(row.id)) {
			return false;
		}
		seen.add(row.id);
		return true;
	});
}
