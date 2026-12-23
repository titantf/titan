"use client";

// What a chest can give, before it is opened (#125). The list comes from
// GET /api/inventory/chests/contents/:id, which builds it from the same pool
// the opening draws from.
import type {
	ChestContents,
	ChestContentsPool,
} from "@hype/contracts/chest-contents";
import { plainText } from "@hype/contracts/colour-codes";
import type { ChestKind } from "@hype/contracts/inventory";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { Skeleton } from "@hype/ui/components/skeleton";
import { useQuery } from "@tanstack/react-query";
import { PackageSearchIcon } from "lucide-react";
import { useState } from "react";
import { ColouredText } from "@/components/name-tags/coloured-text";
import { api } from "@/lib/api-client";
import { qualityColor } from "./constants";
import { ItemImage } from "./item-tile";

/** Chests whose contents the server can list ("Chest", "Chest_<season>"). */
const CHEST_FN_RE = /^Chest(_|$)/;

export const hasChestContents = (fn: string | null | undefined): boolean =>
	CHEST_FN_RE.test(fn ?? "");

const chance = new Intl.NumberFormat("en", { maximumSignificantDigits: 2 });

/** "3%", "0.032%": chance in percent of one roll. */
export function formatChance(pct: number): string {
	return `${chance.format(pct)}%`;
}

function useChestContents(itemId: string) {
	return useQuery({
		queryFn: () =>
			api.get<ChestContents>(`/api/inventory/chests/contents/${itemId}`),
		queryKey: ["chest-contents", itemId],
		staleTime: 5 * 60_000,
	});
}

function poolTitle(pool: ChestContentsPool): string {
	const count = `${pool.total} ${pool.total === 1 ? "item" : "items"}`;
	if (pool.kind === "upgrade") {
		return `${formatChance(pool.chancePct)} chance of the next rarity · ${count}`;
	}
	return pool.chancePct === 100
		? count
		: `${formatChance(pool.chancePct)} · ${count}`;
}

function PoolList({ pool }: { pool: ChestContentsPool }) {
	const each = pool.total > 0 ? pool.chancePct / pool.total : 0;
	return (
		<div className="space-y-1.5">
			<p className="font-medium text-muted-foreground text-xs">
				{poolTitle(pool)}
			</p>
			{pool.items.length === 0 ? (
				<p className="text-muted-foreground text-sm">No items right now.</p>
			) : (
				<ul className="max-h-56 overflow-y-auto rounded-lg bg-muted py-1">
					{pool.items.map((item) => (
						<li
							className="flex items-center gap-2 px-3 py-1.5 text-sm"
							key={item.itemId}
						>
							<div className="size-8 shrink-0">
								<ItemImage
									alt={plainText(item.name)}
									item={item}
									preview={null}
									src={item.image}
								/>
							</div>
							<span className="min-w-0 flex-1 truncate">
								<ColouredText text={item.name} />
							</span>
							<span
								className="shrink-0 text-xs"
								style={{ color: qualityColor(item.quality) }}
							>
								{item.quality}
							</span>
							<span className="w-14 shrink-0 text-right text-muted-foreground text-xs tabular-nums">
								{formatChance(each)}
							</span>
						</li>
					))}
				</ul>
			)}
			{pool.items.length < pool.total ? (
				<p className="text-muted-foreground text-xs">
					Showing {pool.items.length} of {pool.total}.
				</p>
			) : null}
		</div>
	);
}

/** The possible drops of the chest `itemId`, with rarity and chance. */
export function ChestContentsPanel({ itemId }: { itemId: string }) {
	const contents = useChestContents(itemId);
	if (contents.isPending) {
		return <Skeleton className="h-24 w-full" />;
	}
	if (!contents.data) {
		return contents.error ? (
			<p className="text-muted-foreground text-sm">
				Couldn't load what this chest can give.
			</p>
		) : null;
	}
	return (
		<section aria-label="Possible contents" className="min-w-0 space-y-3">
			<h3 className="font-medium text-sm">Possible contents</h3>
			{contents.data.pools.map((pool) => (
				<PoolList key={pool.kind} pool={pool} />
			))}
			<p className="text-muted-foreground text-xs">
				One item per chest; every item in a group is equally likely. A Golden
				Key rolls twice and keeps the better item.
			</p>
			{contents.data.unusual ? (
				<p className="text-muted-foreground text-xs">
					A title or building title has a{" "}
					<span className="font-medium text-foreground">
						{formatChance(contents.data.unusual.chancePct)} chance
					</span>{" "}
					to come out Unusual, with one of {contents.data.unusual.effects}{" "}
					effects.
				</p>
			) : null}
		</section>
	);
}

/** "What's inside" for each kind of chest the player holds. */
export function ChestKindsBar({ kinds }: { kinds: ChestKind[] }) {
	const [open, setOpen] = useState<ChestKind | null>(null);
	const listed = kinds.filter((kind) => hasChestContents(kind.function));
	if (listed.length === 0) {
		return null;
	}
	return (
		<div className="flex flex-wrap items-center gap-2">
			<span className="text-muted-foreground text-sm">What's inside:</span>
			{listed.map((chest) => (
				<Button
					key={chest.itemId}
					onClick={() => setOpen(chest)}
					size="sm"
					type="button"
					variant="outline"
				>
					<PackageSearchIcon />
					<span style={{ color: qualityColor(chest.quality) }}>
						<ColouredText text={chest.name} />
					</span>
				</Button>
			))}
			<Dialog
				onOpenChange={(next) => (next ? null : setOpen(null))}
				open={open !== null}
			>
				<DialogContent className="sm:max-w-lg">
					{open ? (
						<>
							<DialogHeader>
								<DialogTitle style={{ color: qualityColor(open.quality) }}>
									{open.quality} <ColouredText text={open.name} />
								</DialogTitle>
								<DialogDescription>
									What this chest can give, before you open it.
								</DialogDescription>
							</DialogHeader>
							<ChestContentsPanel itemId={open.itemId} />
						</>
					) : null}
				</DialogContent>
			</Dialog>
		</div>
	);
}
