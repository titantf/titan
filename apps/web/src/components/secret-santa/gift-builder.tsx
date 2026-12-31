"use client";

import {
	SANTA_CARD_MAX,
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
import { useId, useState } from "react";
import { ConfirmButton } from "@/components/core/confirm-button";
import { OffFeedSwitch } from "@/components/items/off-feed-switch";
import { useMe } from "@/hooks/use-me";
import { useSessionDraft } from "@/hooks/use-session-draft";
import { useShownZone } from "@/hooks/use-viewer-zone";
import { draftKey, draftVersion } from "@/lib/form-draft";
import { toast } from "@/lib/toast";

import { stampText } from "./format";
import { GiftPicker } from "./gift-picker";
import { Parcel3D } from "./parcel-3d";
import { PaperSwatch } from "./parcel-art";
import type { SantaActions } from "./use-santa";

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

/** What was picked and typed for the gift. */
interface GiftDraft {
	card: string;
	offFeed: boolean;
	paper: SantaPaper;
	picked: SantaGiftableItem[];
}

/** What happens to the items, shown before the gift goes in. */
function confirmText({
	changing,
	closes,
	count,
	locked,
}: {
	changing: boolean;
	closes: string;
	count: number;
	locked: boolean;
}): string {
	const leave =
		count === 1
			? "This item leaves your inventory and goes into the parcel."
			: `These ${count} items leave your inventory and go into the parcel.`;
	const terms = locked
		? `You are matched, so the gift can no longer be taken back, but you can swap items until ${closes}.`
		: `You can swap items until ${closes} and take the gift back until you are matched.`;
	const dropped = changing
		? " Items you dropped from the gift return to your inventory."
		: "";
	return `${leave} ${terms}${dropped}`;
}

/**
 * Pick 1 to 5 copies from your inventory, a paper and a card, then wrap.
 * When a gift is already wrapped, its items are in the list too (they are in
 * the parcel, not in your inventory) so you can keep, swap or drop them.
 * A refresh or a visit to the shop keeps what was picked and typed.
 */
export function GiftBuilder({
	event,
	outgoing,
	actions,
	onCancel,
	onWrapped,
}: {
	event: SantaEventView;
	outgoing: SantaOutgoingView | null;
	actions: SantaActions;
	/** Leaves the wrapped gift as it is. */
	onCancel?: () => void;
	onWrapped: () => void;
}) {
	const zone = useShownZone();
	const id = useId();
	const inParcel = outgoing?.state === "wrapped" ? outgoing.items : [];
	const { data: me } = useMe();
	const [start] = useState<GiftDraft>(() => ({
		card: outgoing?.card ?? "",
		offFeed: outgoing?.offFeed ?? false,
		paper: outgoing?.paper ?? "kraft",
		picked: inParcel,
	}));
	const [gift, setGift, clear] = useSessionDraft(
		draftKey(
			"santa-gift",
			me?.user.id,
			`${event.year}:${outgoing ? draftVersion(start) : ""}`
		),
		start
	);
	const patch = (next: Partial<GiftDraft>) =>
		setGift((now) => ({ ...now, ...next }));
	const { card, offFeed, paper, picked } = gift;
	const [hint, setHint] = useState("");
	const wrap = () =>
		actions.wrap.mutate(
			{ card, items: picked.map((p) => p.id), offFeed, paper },
			{
				onSuccess: () => {
					clear();
					toast.success("Your gift is in.");
					onWrapped();
				},
			}
		);
	return (
		<div className="space-y-6">
			<GiftPicker
				inParcel={inParcel}
				minimum={event.minItemValueCents}
				onChange={(items) => {
					setHint("");
					patch({ picked: items });
				}}
				picked={picked}
			/>
			<div className="grid gap-6 md:grid-cols-[1fr_11rem]">
				<div className="space-y-5">
					<h3 className="font-semibold">2. Wrap it</h3>
					<PaperPicker
						onChange={(next) => patch({ paper: next })}
						value={paper}
					/>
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
							onChange={(e) => patch({ card: e.target.value })}
							placeholder="Read when the parcel is opened, with your name."
							rows={3}
							value={card}
						/>
					</div>
					<OffFeedSwitch
						checked={offFeed}
						onCheckedChange={(next) => patch({ offFeed: next })}
					/>
				</div>
				<div className="sd-desk flex items-end justify-center rounded-2xl px-3 pt-4 pb-2">
					<Parcel3D paper={paper} sealed={picked.length > 0} size={9} />
				</div>
			</div>
			<div className="flex flex-wrap items-center gap-3">
				{picked.length === 0 ? (
					<Button
						onClick={() => setHint("Pick at least one item first.")}
						size="lg"
					>
						Put gift in
					</Button>
				) : (
					<ConfirmButton
						busy={actions.wrap.isPending}
						confirmLabel={inParcel.length > 0 ? "Save gift" : "Put gift in"}
						description={confirmText({
							changing: inParcel.length > 0,
							closes: stampText(event.schedule.signupClosesAt, zone),
							count: picked.length,
							locked: Boolean(outgoing && !outgoing.canUnwrap),
						})}
						onConfirm={wrap}
						size="default"
						title={
							inParcel.length > 0
								? "Save the changed gift?"
								: "Put this gift in?"
						}
						variant="default"
					>
						{inParcel.length > 0 ? "Save changed gift" : "Put gift in"}
					</ConfirmButton>
				)}
				<p
					aria-live="polite"
					className={cn(
						"text-sm",
						hint ? "text-warning" : "text-muted-foreground"
					)}
					role="status"
				>
					{hint || "You join the moment your gift is in."}
				</p>
			</div>
			{onCancel ? (
				<Button
					onClick={() => {
						clear();
						onCancel();
					}}
					variant="ghost"
				>
					Keep the gift as it is
				</Button>
			) : null}
		</div>
	);
}
