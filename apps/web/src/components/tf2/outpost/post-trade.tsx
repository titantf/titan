"use client";

// Post a trade on Outpost's slot page: the items you have on the left, an
// arrow, what you want on the right; under them your notes and your Steam
// trade offer link. The board keeps the post; the trade itself happens in
// Steam, through that link.

import { MAX_NOTE_LENGTH, type OwnedItem } from "@hype/contracts/tf2-trading";
import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { Label } from "@hype/ui/components/label";
import { Switch } from "@hype/ui/components/switch";
import { Textarea } from "@hype/ui/components/textarea";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowDownIcon, ArrowRightIcon } from "lucide-react";
import { type ReactNode, useState } from "react";

import { ListingsUsed } from "@/components/market/posts/listings-used";
import { useMe } from "@/hooks/use-me";
import { useKeptDraft } from "@/hooks/use-session-draft";
import { draftKey } from "@/lib/form-draft";
import { createTrade } from "@/lib/tf2/trading";

import { BackpackItems } from "./backpack-items";
import {
	checkDraft,
	type DraftField,
	type DraftProblems,
	type DraftWant,
	EMPTY_DRAFT,
	SIDE_MAX,
	shownWant,
	type TradeDraft,
	wantedItem,
	withWant,
} from "./post-draft";
import { Slot, SlotGrid } from "./slot-grid";
import { tradeError } from "./trade-errors";
import { TradeItem } from "./trade-items";
import { refreshTrades, useTradeUsage } from "./use-trades";
import { WantDialog } from "./want-dialog";
import { WantOptions } from "./want-options";

const STEAM_LINK_HELP =
	"https://steamcommunity.com/my/tradeoffers/privacy#trade_offer_access_url";
/** A slot's tile fills its cell instead of keeping the board's row size. */
const IN_SLOT = "w-full sm:w-full";

function wantName(want: DraftWant): string {
	return want.kind === "item" ? wantedItem(want).name : "the offers";
}

function FieldProblem({ children, id }: { children: ReactNode; id: string }) {
	return children ? (
		<p className="text-destructive text-sm" id={id} role="alert">
			{children}
		</p>
	) : null;
}

/** A wanted item, which opens to be changed, or wanted offers on a plate. */
function WantSlot({
	onChange,
	want,
}: {
	onChange: () => void;
	want: DraftWant;
}) {
	const shown = shownWant(want);
	if (shown.kind === "item") {
		return (
			<TradeItem
				className={IN_SLOT}
				item={shown.item}
				onChange={onChange}
				quantity={shown.quantity}
			/>
		);
	}
	return (
		<span className="flex aspect-square w-full items-center justify-center rounded-[min(16%,15px)] bg-muted p-1.5 text-center font-semibold text-xs leading-tight">
			<span className="line-clamp-3 break-words">{shown.text}</span>
		</span>
	);
}

export function PostTrade({
	onCancel,
	onPosted,
}: {
	onCancel: () => void;
	/** Called with the new trade's id once the board has it. */
	onPosted: (id: string) => void;
}) {
	const client = useQueryClient();
	const [draft, setDraft] = useState<TradeDraft>(EMPTY_DRAFT);
	const { data: me } = useMe();
	// Without the trade offer link: it holds a token of the Steam account.
	const { tradeOfferUrl: _link, ...kept } = draft;
	const clearDraft = useKeptDraft(
		draftKey("outpost-trade", me?.user.id),
		kept,
		(saved) => setDraft((now) => ({ ...now, ...saved }))
	);
	const [problems, setProblems] = useState<DraftProblems>({});
	const [failed, setFailed] = useState("");
	const [picking, setPicking] = useState<"haves" | "wants" | null>(null);
	/** The slot of the wanted item being changed. */
	const [changing, setChanging] = useState<number | null>(null);
	const changed = changing === null ? undefined : draft.wants[changing];
	const usage = useTradeUsage();
	const post = useMutation({
		mutationFn: createTrade,
		onError: (error) =>
			setFailed(tradeError(error, "Couldn't post the trade.")),
		onSuccess: (listing) => {
			clearDraft();
			onPosted(listing.id);
			refreshTrades(client);
		},
	});

	const change = (patch: Partial<TradeDraft>) => {
		setDraft((now) => ({ ...now, ...patch }));
		// A changed part is no longer known to be wrong.
		setProblems((now) => {
			const next = { ...now };
			for (const field of Object.keys(patch) as DraftField[]) {
				delete next[field];
			}
			return next;
		});
		setFailed("");
	};
	const submit = () => {
		const checked = checkDraft(draft);
		if ("problems" in checked) {
			setProblems(checked.problems);
			return;
		}
		setProblems({});
		post.mutate(checked.input);
	};
	const dropHave = (item: OwnedItem) =>
		change({
			haves: draft.haves.filter((other) => other.assetId !== item.assetId),
		});

	return (
		<>
			<form
				aria-label="Post a trade"
				className="space-y-5 rounded-xl bg-card p-3 sm:p-5"
				onSubmit={(event) => {
					event.preventDefault();
					submit();
				}}
			>
				<div className="flex flex-col gap-4 md:flex-row md:items-start md:gap-6">
					<div className="min-w-0 flex-1 space-y-2">
						<SlotGrid
							addLabel="Add an item you have"
							filled={draft.haves.length}
							max={SIDE_MAX.haves}
							onAdd={() => setPicking("haves")}
							title="Has"
						>
							{draft.haves.map((item) => (
								<Slot
									key={item.assetId}
									name={item.name}
									onRemove={() => dropHave(item)}
								>
									<TradeItem className={IN_SLOT} item={item} />
								</Slot>
							))}
						</SlotGrid>
						<FieldProblem id="trade-haves-problem">
							{problems.haves}
						</FieldProblem>
					</div>
					<span
						aria-hidden
						className="flex size-10 shrink-0 items-center justify-center self-center rounded-full bg-brand text-brand-foreground md:mt-12 md:self-start"
					>
						<ArrowRightIcon className="hidden size-5 md:block" />
						<ArrowDownIcon className="size-5 md:hidden" />
					</span>
					<div className="min-w-0 flex-1 space-y-2">
						<SlotGrid
							addLabel="Add something you want"
							filled={draft.wants.length}
							max={SIDE_MAX.wants}
							onAdd={() => setPicking("wants")}
							title="Wants"
						>
							{draft.wants.map((want, index) => (
								<Slot
									// biome-ignore lint/suspicious/noArrayIndexKey: wants have no id; a want keeps its place until one is removed
									key={`${want.kind}-${index}`}
									name={wantName(want)}
									onRemove={() =>
										change({
											wants: draft.wants.filter((_, at) => at !== index),
										})
									}
								>
									<WantSlot onChange={() => setChanging(index)} want={want} />
								</Slot>
							))}
						</SlotGrid>
						<FieldProblem id="trade-wants-problem">
							{problems.wants}
						</FieldProblem>
					</div>
				</div>
				<div className="space-y-2">
					<Textarea
						aria-describedby={problems.note ? "trade-note-problem" : undefined}
						aria-invalid={problems.note ? true : undefined}
						aria-label="Notes"
						maxLength={MAX_NOTE_LENGTH}
						onChange={(event) => change({ note: event.target.value })}
						placeholder="Notes"
						rows={3}
						value={draft.note}
					/>
					<FieldProblem id="trade-note-problem">{problems.note}</FieldProblem>
				</div>
				<div className="space-y-2">
					<div className="flex flex-wrap items-center gap-2">
						<Input
							aria-describedby={
								problems.tradeOfferUrl ? "trade-link-problem" : undefined
							}
							aria-invalid={problems.tradeOfferUrl ? true : undefined}
							aria-label="Your Steam trade offer link"
							autoComplete="off"
							className="min-w-0 flex-1 basis-64"
							inputMode="url"
							onChange={(event) =>
								change({ tradeOfferUrl: event.target.value })
							}
							placeholder="Your Steam trade offer link"
							value={draft.tradeOfferUrl}
						/>
						<a
							className="font-medium text-sm underline-offset-4 hover:underline"
							href={STEAM_LINK_HELP}
							rel="noopener noreferrer"
							target="_blank"
						>
							Find it in Steam
						</a>
					</div>
					<FieldProblem id="trade-link-problem">
						{problems.tradeOfferUrl}
					</FieldProblem>
				</div>
				<div className="flex items-start gap-3">
					<Switch
						checked={draft.shareToFeed}
						id="trade-share-to-feed"
						onCheckedChange={(shareToFeed) => change({ shareToFeed })}
					/>
					<div className="space-y-0.5">
						<Label htmlFor="trade-share-to-feed">
							Share in the activity feed
						</Label>
						<p className="text-muted-foreground text-xs">
							Your trade shows in the feed with what you have and want. Off: it
							is only on the board.
						</p>
					</div>
				</div>
				<FieldProblem id="trade-post-problem">{failed}</FieldProblem>
				<div className="flex flex-wrap items-center gap-2">
					<Button busy={post.isPending} type="submit">
						Post trade
					</Button>
					<Button
						onClick={() => {
							clearDraft();
							onCancel();
						}}
						type="button"
						variant="secondary"
					>
						Cancel
					</Button>
					{usage.data ? (
						<ListingsUsed
							max={usage.data.maxOpen}
							open={usage.data.open}
							plus={usage.data.plus}
						/>
					) : null}
				</div>
			</form>
			{/* Outside the form: a picker's own form must not post the trade. */}
			<BackpackItems
				max={SIDE_MAX.haves}
				onChange={(haves) => change({ haves })}
				onOpenChange={(open) => setPicking(open ? "haves" : null)}
				open={picking === "haves"}
				picked={draft.haves}
			/>
			<WantDialog
				onOpenChange={(open) => setPicking(open ? "wants" : null)}
				onPick={(want) => {
					change({ wants: withWant(draft.wants, want) });
					setPicking(null);
				}}
				open={picking === "wants"}
			/>
			{changing !== null && changed?.kind === "item" ? (
				<WantOptions
					onClose={() => setChanging(null)}
					onSave={(want) => {
						change({ wants: withWant(draft.wants, want, changing) });
						setChanging(null);
					}}
					want={changed}
				/>
			) : null}
		</>
	);
}
