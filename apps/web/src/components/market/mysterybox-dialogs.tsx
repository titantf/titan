"use client";

import { plainText } from "@hype/contracts/colour-codes";
import {
	MYSTERYBOX_MAX_ITEMS,
	MYSTERYBOX_MESSAGE_MAX,
	MYSTERYBOX_NAME_MAX,
} from "@hype/contracts/market-limits";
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
import { ScrollArea } from "@hype/ui/components/scroll-area";
import { Skeleton } from "@hype/ui/components/skeleton";
import { Textarea } from "@hype/ui/components/textarea";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";

import { QueryError } from "@/components/site/query-state";
import { RevealCard } from "@/components/unbox/reveal-card";
import type { UnboxItem } from "@/components/unbox/types";
import { api } from "@/lib/api-client";
import { useAttemptKey } from "@/lib/attempt-keys";

import { ItemImage, ItemTooltip } from "./item-tile";
import { PackingBox, SEAL_MS, stillPage } from "./mysterybox-pack";
import type {
	BoxContent,
	CreateMysteryboxBody,
	Items,
	StakeItem,
} from "./types";
import { MARKET_KEY, useMarketAction } from "./use-market-action";

const MAX_ITEMS = MYSTERYBOX_MAX_ITEMS;

/** new_mysterybox.php + load_inventory_items_for_mysterybox.php */
export function CreateMysteryboxDialog({
	open,
	onOpenChange,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
}) {
	const [name, setName] = useState("");
	const [message, setMessage] = useState("");
	const [price, setPrice] = useState("");
	const [search, setSearch] = useState("");
	const [selected, setSelected] = useState<string[]>([]);
	const stake = useQuery({
		enabled: open,
		queryFn: () =>
			api.get<Items<StakeItem>>("/api/market/mysteryboxes/stake-items"),
		queryKey: [...MARKET_KEY, "stake-items"],
	});
	// Every item seen so far: a packed item stays known after the inventory
	// reloads without it (the box is created while it is being sealed).
	const known = useRef(new Map<string, StakeItem>());
	const packed = useMemo(() => {
		for (const b of stake.data?.items ?? []) {
			known.current.set(b.id, b);
		}
		return selected.flatMap((id) => known.current.get(id) ?? []);
	}, [stake.data, selected]);
	// Where a picked item was on screen, for its flight into the box.
	const origins = useRef(new Map<string, DOMRect>());
	// The box is created: it closes and is taped before the dialog goes.
	const [sealed, setSealed] = useState(false);
	const sealTimer = useRef<number | undefined>(undefined);
	useEffect(() => () => window.clearTimeout(sealTimer.current), []);
	const filtered = useMemo(() => {
		const q = search.trim().toUpperCase();
		return (stake.data?.items ?? []).filter(
			(b) =>
				!selected.includes(b.id) &&
				`${b.item.quality} ${plainText(b.item.name)}`.toUpperCase().includes(q)
		);
	}, [stake.data, search, selected]);

	const attempt = useAttemptKey();
	const create = useMarketAction(
		(vars: CreateMysteryboxBody) =>
			api.post<{ id: string }>("/api/market/mysteryboxes", vars, {
				idempotencyKey: attempt.keyFor(vars),
			}),
		{
			onSuccess: () => {
				attempt.reset();
				setSealed(true);
				sealTimer.current = window.setTimeout(
					() => {
						setName("");
						setMessage("");
						setPrice("");
						setSelected([]);
						setSealed(false);
						onOpenChange(false);
					},
					stillPage() ? 0 : SEAL_MS
				);
			},
			success: () => "Your mystery box is now for sale.",
		}
	);
	const empty =
		stake.data && stake.data.items.length === 0 && selected.length === 0;

	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent className="sm:max-w-3xl">
				<DialogHeader>
					<DialogTitle>Create a mystery box</DialogTitle>
					<DialogDescription>
						Bundle items from your inventory and sell them as a surprise. They
						leave your inventory until the box is sold or withdrawn.
					</DialogDescription>
				</DialogHeader>
				{empty ? (
					<div className="rounded-md border border-dashed p-6 text-center text-sm">
						<p className="font-medium">No items in your inventory.</p>
						<p className="mt-1 text-muted-foreground">
							Mystery boxes are made from items in your inventory.
						</p>
					</div>
				) : (
					<form
						className="grid gap-4 md:grid-cols-2"
						onSubmit={(e) => {
							e.preventDefault();
							create.mutate({ itemIds: selected, message, name, price });
						}}
					>
						<div className="space-y-3">
							<div className="space-y-1">
								<Label htmlFor="box-name">Name</Label>
								<Input
									id="box-name"
									maxLength={MYSTERYBOX_NAME_MAX}
									onChange={(e) => setName(e.target.value)}
									placeholder="Supreme Box"
									value={name}
								/>
							</div>
							<div className="space-y-1">
								<Label htmlFor="box-message">Message</Label>
								<Textarea
									id="box-message"
									maxLength={MYSTERYBOX_MESSAGE_MAX}
									onChange={(e) => setMessage(e.target.value)}
									placeholder="What might be inside…"
									rows={3}
									value={message}
								/>
							</div>
							<div className="space-y-1">
								<Label htmlFor="box-price">Price ($)</Label>
								<Input
									id="box-price"
									inputMode="decimal"
									min="0.01"
									onChange={(e) => setPrice(e.target.value)}
									placeholder="99.99"
									step="0.01"
									type="number"
									value={price}
								/>
							</div>
							<PackingBox
								entries={packed}
								max={MAX_ITEMS}
								onRemove={(id) => setSelected((s) => s.filter((x) => x !== id))}
								origins={origins}
								sealed={sealed}
							/>
						</div>
						<div className="space-y-2">
							<Input
								aria-label="Search your inventory"
								onChange={(e) => setSearch(e.target.value)}
								placeholder="Search your inventory…"
								value={search}
							/>
							<ScrollArea className="h-72 rounded-md border">
								{stake.isPending ? (
									<div className="grid grid-cols-5 gap-2 p-2">
										{Array.from({ length: 10 }, (_, i) => (
											<Skeleton className="aspect-square" key={String(i)} />
										))}
									</div>
								) : null}
								{stake.error ? (
									<div className="p-2">
										<QueryError
											error={stake.error}
											onRetry={() => stake.refetch()}
											title="Couldn't load your inventory"
										/>
									</div>
								) : null}
								<div className="grid grid-cols-5 gap-2 p-2">
									{filtered.map((b) => (
										<button
											className="arcade-pop-in rounded-md p-0.5 outline-none transition-transform focus-visible:ring-2 active:scale-90"
											disabled={selected.length >= MAX_ITEMS || sealed}
											key={b.id}
											onClick={(e) => {
												origins.current.set(
													b.id,
													e.currentTarget.getBoundingClientRect()
												);
												setSelected((s) => [...s, b.id]);
											}}
											type="button"
										>
											<ItemTooltip item={b.item}>
												<ItemImage item={b.item} />
											</ItemTooltip>
										</button>
									))}
								</div>
							</ScrollArea>
						</div>
						<DialogFooter className="md:col-span-2">
							<Button
								disabled={
									create.isPending ||
									sealed ||
									!name.trim() ||
									!(Number(price) > 0) ||
									selected.length === 0
								}
								type="submit"
							>
								{sealed ? "Sealed" : null}
								{!sealed && create.isPending ? "Creating…" : null}
								{sealed || create.isPending ? null : "Create mystery box"}
							</Button>
						</DialogFooter>
					</form>
				)}
			</DialogContent>
		</Dialog>
	);
}

/** Gap between cards when "Reveal all" flips the rest. */
const REVEAL_ALL_STAGGER_MS = 90;

/** One mystery box entry as an unbox card (face is the item's own picture). */
function toUnboxItem(entry: BoxContent, shown: boolean): UnboxItem {
	const name = plainText(entry.item?.name) || "Unknown item";
	const quality = entry.item?.quality ?? "";
	return {
		image: shown ? (
			<ItemTooltip item={entry.item}>
				<ItemImage item={entry.item} />
			</ItemTooltip>
		) : (
			// Not revealed yet: no preview card, it would give the item away.
			<ItemImage item={entry.item} preview={false} />
		),
		key: entry.id,
		label: [quality, name].filter(Boolean).join(" "),
		name,
		quality,
	};
}

/** Opening animation after buy_mysterybox.php: click each card to reveal. */
export function RevealDialog({
	items,
	onOpenChange,
}: {
	items: BoxContent[] | null;
	onOpenChange: (open: boolean) => void;
}) {
	// Revealed positions, each with the flip delay it was given (kept stable
	// so a card never restarts its flip on a later render).
	const [revealed, setRevealed] = useState<Map<number, number>>(new Map());
	const all = items ?? [];
	const count = all.filter((entry) => revealed.has(entry.position)).length;
	const left = all.length - count;
	const revealOne = (position: number) =>
		setRevealed((s) => (s.has(position) ? s : new Map(s).set(position, 0)));
	const revealAll = () =>
		setRevealed((s) => {
			const next = new Map(s);
			let i = 0;
			for (const entry of all) {
				if (!next.has(entry.position)) {
					next.set(entry.position, i * REVEAL_ALL_STAGGER_MS);
					i += 1;
				}
			}
			return next;
		});
	return (
		<Dialog
			onOpenChange={(open) => {
				if (!open) {
					setRevealed(new Map());
				}
				onOpenChange(open);
			}}
			open={items !== null}
		>
			<DialogContent className="sm:max-w-xl">
				<DialogHeader>
					<DialogTitle>Mystery box</DialogTitle>
					<DialogDescription>
						Click a card to reveal it. The items are already in your inventory.
					</DialogDescription>
				</DialogHeader>
				<div className="-mx-1 max-h-[60vh] overflow-y-auto overflow-x-hidden px-1 py-1">
					<div className="grid grid-cols-3 justify-items-center gap-2 sm:grid-cols-4">
						{all.map((entry) => {
							const delay = revealed.get(entry.position);
							const shown = delay !== undefined;
							return (
								<RevealCard
									delayMs={delay ?? 0}
									flipped={shown}
									item={toUnboxItem(entry, shown)}
									key={entry.id}
									onFlip={() => revealOne(entry.position)}
								/>
							);
						})}
					</div>
				</div>
				<p
					aria-live="polite"
					className="text-muted-foreground text-sm"
					role="status"
				>
					{left === 0
						? "All items revealed."
						: `${count} of ${all.length} revealed`}
				</p>
				<DialogFooter>
					<Button disabled={left === 0} onClick={revealAll} variant="outline">
						Reveal all
					</Button>
					<Button onClick={() => onOpenChange(false)}>Done</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
