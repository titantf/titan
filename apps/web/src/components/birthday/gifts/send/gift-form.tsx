"use client";

import {
	BIRTHDAY_GIFT_NOTE_MAX,
	type BirthdayGiftableItem,
} from "@hype/contracts/birthday-gifts";
import { Button } from "@hype/ui/components/button";
import { Label } from "@hype/ui/components/label";
import { Textarea } from "@hype/ui/components/textarea";

import { useFormErrors } from "@/hooks/use-form-errors";

import { draftProblems, type GiftDraft } from "../gift-rules";
import { GiftWrapArt } from "../gift-wrap-art";
import { WrapPicker } from "../wrap-picker";
import { ItemPicker } from "./item-picker";

/**
 * Step 1 of the send flow: the items that go in, the paper and
 * the note. "Review gift" checks what the form can check and moves on; the
 * draft lives in the parent, so Back from the review keeps it.
 */
export function GiftForm({
	friendName,
	draft,
	onDraftChange,
	picked,
	onPickedChange,
	onReview,
}: {
	friendName: string;
	draft: GiftDraft;
	onDraftChange: (draft: GiftDraft) => void;
	picked: BirthdayGiftableItem[];
	onPickedChange: (items: BirthdayGiftableItem[]) => void;
	onReview: () => void;
}) {
	const form = useFormErrors();
	const set = (change: Partial<GiftDraft>) =>
		onDraftChange({ ...draft, ...change });
	const problems = () => {
		const found = draftProblems(draft);
		return {
			"gift-items": found.items,
			"gift-note": found.note,
		};
	};

	return (
		<form
			className="space-y-8"
			noValidate
			onSubmit={form.onSubmit(onReview, problems)}
		>
			<section className="space-y-4">
				<h3 className="font-semibold text-lg">1. What's inside</h3>
				<p className="text-muted-foreground text-sm">
					A gift holds items from your inventory, and it passes the same checks
					as a trade.
				</p>
				<ItemPicker
					error={form.error("gift-items")}
					invalid={form.invalid("gift-items")}
					onChange={(items) => {
						form.clear("gift-items");
						onPickedChange(items);
						set({ items: items.map((i) => i.id) });
					}}
					picked={picked}
				/>
			</section>

			<section className="grid gap-6 md:grid-cols-[1fr_12rem]">
				<div className="space-y-5">
					<h3 className="font-semibold text-lg">2. Wrap it</h3>
					<WrapPicker onChange={(wrap) => set({ wrap })} value={draft.wrap} />
					<div className="space-y-1.5">
						<div className="flex items-baseline justify-between gap-3">
							<Label htmlFor="gift-note">Note (optional)</Label>
							<span className="text-muted-foreground text-xs tabular-nums">
								{draft.note.length} of {BIRTHDAY_GIFT_NOTE_MAX}
							</span>
						</div>
						<Textarea
							id="gift-note"
							maxLength={BIRTHDAY_GIFT_NOTE_MAX}
							onChange={(e) => {
								form.clear("gift-note");
								set({ note: e.target.value });
							}}
							placeholder={`Happy birthday, ${friendName}!`}
							rows={3}
							value={draft.note}
							{...form.invalid("gift-note")}
						/>
						{form.error("gift-note")}
					</div>
				</div>
				<div className="flex items-center justify-center rounded-2xl bg-tint px-3 py-6">
					<GiftWrapArt size={128} wrap={draft.wrap} />
				</div>
			</section>

			<div className="flex flex-wrap items-center gap-3">
				<Button size="lg" type="submit">
					Review gift
				</Button>
				<p className="text-muted-foreground text-sm">
					Nothing leaves your inventory until you confirm.
				</p>
			</div>
		</form>
	);
}
