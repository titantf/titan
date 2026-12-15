"use client";

import { plainText } from "@hype/contracts/colour-codes";
import type { PageResult } from "@hype/contracts/pagination";
import {
	SANTA_CARD_MAX,
	SANTA_GIFT_MAX_ITEMS,
	SANTA_PAPER_LABELS,
	SANTA_PAPERS,
	type SantaEventView,
	type SantaGiftableItem,
	type SantaOutgoingView,
	type SantaPaper,
} from "@hype/contracts/secret-santa";
import { Button } from "@hype/ui/components/button";
import { Label } from "@hype/ui/components/label";
import { Textarea } from "@hype/ui/components/textarea";
import { cn } from "@hype/ui/lib/utils";
import { useQuery } from "@tanstack/react-query";
import { CheckIcon } from "lucide-react";
import Link from "next/link";
import { useId, useState } from "react";
import { ConfirmButton } from "@/components/core/confirm-button";
import { Credits } from "@/components/core/num";
import { ItemImg, itemFrame } from "@/components/items/item-image";
import { ColouredText } from "@/components/name-tags/coloured-text";
import { QueryView } from "@/components/site/query-state";
import { SKULLET_BLOCK, useIsSample } from "@/components/site/skullet";
import { api } from "@/lib/api-client";
import { formatCredits } from "@/lib/format";
import { toast } from "@/lib/toast";

import { utcStamp } from "./format";
import { PaperSwatch, ParcelArt } from "./parcel-art";
import { SAMPLE_GIFTABLE } from "./santa-sample";
import { SANTA_KEY, type SantaActions } from "./use-santa";

const PAGE_SIZE = 24;

/** One copy: its art in the quality frame, its name and shop value. */
export function GiftItem({
	item,
	className,
	onDesk = false,
}: {
	item: SantaGiftableItem;
	className?: string;
	/** Drawn on the dark desk: the value takes the desk's soft ink. */
	onDesk?: boolean;
}) {
	const isSample = useIsSample();
	return (
		<span className={cn("flex min-w-0 flex-col gap-1.5", className)}>
			{isSample ? (
				<span className="aspect-square rounded-xl" {...SKULLET_BLOCK} />
			) : (
				<span
					className="item-frame flex aspect-square items-center justify-center overflow-hidden rounded-xl"
					{...itemFrame(item.quality)}
				>
					<ItemImg
						alt={`${item.quality} ${plainText(item.name)}`}
						className="p-1.5"
						image={item.image}
						preview={{
							image: item.image,
							itemId: item.itemId,
							name: item.name,
							quality: item.quality,
							type: item.type,
						}}
						quality={item.quality}
					/>
				</span>
			)}
			<span className="line-clamp-2 font-medium text-xs leading-tight">
				<ColouredText text={item.name} />
			</span>
			<span
				className={cn(
					"text-xs tabular-nums",
					onDesk ? "sd-desk-soft" : "text-muted-foreground"
				)}
			>
				<Credits cents={item.valueCents} />
			</span>
		</span>
	);
}

function PaperPicker({
	value,
	onChange,
}: {
	value: SantaPaper;
	onChange: (paper: SantaPaper) => void;
}) {
	const name = useId();
	return (
		<fieldset>
			<legend className="mb-2 font-semibold text-sm">Wrapping paper</legend>
			<div className="flex flex-wrap gap-2">
				{SANTA_PAPERS.map((paper) => (
					<label
						className={cn(
							"flex cursor-pointer flex-col items-center gap-1.5 rounded-xl p-2 text-xs transition-colors has-focus-visible:ring-2 has-focus-visible:ring-ring",
							value === paper ? "bg-brand/15 font-semibold" : "bg-tint"
						)}
						key={paper}
					>
						<input
							checked={value === paper}
							className="sr-only"
							name={name}
							onChange={() => onChange(paper)}
							type="radio"
							value={paper}
						/>
						<PaperSwatch className="size-12" paper={paper} />
						{SANTA_PAPER_LABELS[paper]}
					</label>
				))}
			</div>
		</fieldset>
	);
}

/**
 * Pick 1 to 5 copies from your inventory, a paper and a card, then wrap.
 * When a gift is already wrapped, its items are in the list too (they are in
 * the parcel, not in your inventory) so you can keep, swap or drop them.
 */
export function GiftBuilder({
	event,
	outgoing,
	recipientName,
	actions,
	onWrapped,
}: {
	event: SantaEventView;
	outgoing: SantaOutgoingView | null;
	recipientName: string;
	actions: SantaActions;
	onWrapped: () => void;
}) {
	const id = useId();
	const inParcel = outgoing?.state === "wrapped" ? outgoing.items : [];
	const [page, setPage] = useState(1);
	const [picked, setPicked] = useState<SantaGiftableItem[]>(inParcel);
	const [paper, setPaper] = useState<SantaPaper>(outgoing?.paper ?? "kraft");
	const [card, setCard] = useState(outgoing?.card ?? "");
	const [hint, setHint] = useState("");
	const list = useQuery({
		queryFn: () =>
			api.get<PageResult<SantaGiftableItem>>("/api/secret-santa/giftable", {
				limit: PAGE_SIZE,
				page,
			}),
		queryKey: [...SANTA_KEY, "giftable", page],
	});
	const choicesOf = (result: PageResult<SantaGiftableItem>) =>
		page === 1 ? [...inParcel, ...result.items] : result.items;
	const full = picked.length >= SANTA_GIFT_MAX_ITEMS;
	const isPicked = (item: SantaGiftableItem) =>
		picked.some((p) => p.id === item.id);
	const toggle = (item: SantaGiftableItem) => {
		setHint("");
		if (isPicked(item)) {
			setPicked(picked.filter((p) => p.id !== item.id));
		} else if (full) {
			setHint(`A gift holds at most ${SANTA_GIFT_MAX_ITEMS} items.`);
		} else {
			setPicked([...picked, item]);
		}
	};
	const wrap = () =>
		actions.wrap.mutate(
			{ card, items: picked.map((p) => p.id), paper },
			{
				onSuccess: () => {
					toast.success("Your gift is wrapped.");
					onWrapped();
				},
			}
		);
	const minimum = formatCredits(event.minItemValueCents);
	return (
		<div className="space-y-6">
			<div>
				<div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-4">
					<h3 className="font-semibold">1. Pick the items</h3>
					<p className="text-muted-foreground text-sm tabular-nums">
						{picked.length} of {SANTA_GIFT_MAX_ITEMS} picked
					</p>
				</div>
				<p className="mb-3 text-muted-foreground text-sm">
					Only copies worth more than {minimum} each are listed. Favourited
					items, gift cards, Titan+ passes, EXP packs and refund tickets cannot
					be given.
				</p>
				<QueryView
					data={list.data}
					empty={
						<div className="rounded-2xl bg-tint p-5">
							<p className="font-semibold">
								Nothing in your inventory can be given yet
							</p>
							<p className="mt-1 text-muted-foreground text-sm">
								A gift item must be worth more than {minimum} at the shop price.
								Unfavourite an item to make it available, or get one from the
								shop or the market.
							</p>
							<div className="mt-3 flex flex-wrap gap-2">
								<Button
									nativeButton={false}
									render={<Link href="/inventory" />}
									variant="outline"
								>
									Open inventory
								</Button>
								<Button
									nativeButton={false}
									render={<Link href="/shop" />}
									variant="outline"
								>
									Open shop
								</Button>
							</div>
						</div>
					}
					error={list.error}
					isEmpty={(result) => choicesOf(result).length === 0}
					label="Loading your items"
					loading={list.isPending}
					onRetry={list.refetch}
					sample={SAMPLE_GIFTABLE}
				>
					{(result) => (
						<ul className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6">
							{choicesOf(result).map((item) => {
								const on = isPicked(item);
								return (
									<li key={item.id}>
										<button
											aria-pressed={on}
											className={cn(
												"relative w-full rounded-2xl p-1.5 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
												on ? "bg-brand/20" : "hover:bg-tint"
											)}
											onClick={() => toggle(item)}
											type="button"
										>
											<GiftItem item={item} />
											{on ? (
												<span className="absolute top-2.5 right-2.5 flex size-5 items-center justify-center rounded-full bg-brand text-brand-foreground">
													<CheckIcon aria-hidden="true" className="size-3.5" />
												</span>
											) : null}
										</button>
									</li>
								);
							})}
						</ul>
					)}
				</QueryView>
				{list.data && list.data.pages > 1 ? (
					<div className="mt-3 flex items-center justify-between gap-3 text-sm">
						<Button
							disabled={page <= 1}
							onClick={() => setPage(page - 1)}
							variant="outline"
						>
							Previous
						</Button>
						<span className="text-muted-foreground tabular-nums">
							Page {page} of {list.data.pages}
						</span>
						<Button
							disabled={page >= list.data.pages}
							onClick={() => setPage(page + 1)}
							variant="outline"
						>
							Next
						</Button>
					</div>
				) : null}
				<p
					aria-live="polite"
					className="mt-2 min-h-5 text-sm text-warning"
					role="status"
				>
					{hint}
				</p>
			</div>
			<div className="grid gap-6 md:grid-cols-[1fr_11rem]">
				<div className="space-y-5">
					<h3 className="font-semibold">2. Wrap it</h3>
					<PaperPicker onChange={setPaper} value={paper} />
					<div className="space-y-1.5">
						<div className="flex items-baseline justify-between gap-3">
							<Label htmlFor={`${id}-card`}>Card (optional)</Label>
							<span className="text-muted-foreground text-xs tabular-nums">
								{card.length} of {SANTA_CARD_MAX}
							</span>
						</div>
						<Textarea
							id={`${id}-card`}
							maxLength={SANTA_CARD_MAX}
							onChange={(e) => setCard(e.target.value)}
							placeholder="Read when the parcel is opened, with your name."
							rows={3}
							value={card}
						/>
					</div>
				</div>
				<div className="sd-desk flex items-end justify-center rounded-2xl px-3 pt-4">
					<ParcelArt
						className="w-full max-w-40"
						paper={paper}
						sealed={picked.length > 0}
					/>
				</div>
			</div>
			<div className="flex flex-wrap items-center gap-3">
				{picked.length === 0 ? (
					<Button
						onClick={() => setHint("Pick at least one item first.")}
						size="lg"
					>
						Wrap gift
					</Button>
				) : (
					<ConfirmButton
						confirmLabel="Wrap gift"
						description={`${picked.length === 1 ? "This item leaves" : `These ${picked.length} items leave`} your inventory and ${picked.length === 1 ? "waits" : "wait"} in the parcel for ${recipientName}. ${
							outgoing?.canUnwrap === false
								? `You can still change the gift until ${utcStamp(event.schedule.finalAt)}, but not take it back.`
								: `You can change or unwrap it until ${utcStamp(event.schedule.giftDeadlineAt)}.`
						}${inParcel.length > 0 ? " Items you dropped from the gift return to your inventory." : ""}`}
						disabled={actions.wrap.isPending}
						onConfirm={wrap}
						size="default"
						title={
							inParcel.length > 0 ? "Wrap the changed gift?" : "Wrap this gift?"
						}
						variant="default"
					>
						{inParcel.length > 0 ? "Wrap changed gift" : "Wrap gift"}
					</ConfirmButton>
				)}
				<p className="text-muted-foreground text-sm">
					A gift counts only once it is wrapped.
				</p>
			</div>
		</div>
	);
}
