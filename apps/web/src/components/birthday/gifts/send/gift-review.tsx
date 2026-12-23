"use client";

import {
	BIRTHDAY_WRAP_LABELS,
	type BirthdayFriend,
	type BirthdayGift,
	type BirthdayGiftableItem,
} from "@hype/contracts/birthday-gifts";
import { Button } from "@hype/ui/components/button";
import { useEffect, useRef, useState } from "react";

import { GiftItemWithName } from "../gift-contents";
import { type GiftDraft, giftErrorText, giftInput } from "../gift-rules";
import { GiftWrapArt } from "../gift-wrap-art";
import { useSendGift } from "../use-birthday-gifts";

/** The picked items. */
function ReviewContents({ picked }: { picked: BirthdayGiftableItem[] }) {
	return (
		<ul className="flex flex-wrap gap-2">
			{picked.map((item) => (
				<li key={item.id}>
					<GiftItemWithName item={item} size={56} />
				</li>
			))}
		</ul>
	);
}

/**
 * Step 2 of the send flow: everything the gift holds, once more, and the
 * one button that sends it. Errors stay here, under the button, so the
 * draft can be fixed with Back.
 */
export function GiftReview({
	friend,
	draft,
	picked,
	onBack,
	onSent,
}: {
	friend: BirthdayFriend;
	draft: GiftDraft;
	picked: BirthdayGiftableItem[];
	onBack: () => void;
	onSent: (gift: BirthdayGift) => void;
}) {
	const send = useSendGift();
	const [error, setError] = useState<string | null>(null);
	const headingRef = useRef<HTMLHeadingElement>(null);
	const name = friend.name || friend.steamId;
	const input = giftInput(friend.steamId, draft);

	// The form this replaced had focus: start the review at its heading.
	useEffect(() => {
		headingRef.current?.focus();
	}, []);

	const submit = () => {
		if (!input || send.isPending) {
			return;
		}
		setError(null);
		send.mutate(input, {
			onError: (failure) => setError(giftErrorText(failure)),
			onSuccess: ({ gift }) => onSent(gift),
		});
	};

	return (
		<section aria-labelledby="gift-review-title" className="space-y-6">
			<h3
				className="font-semibold text-lg outline-none"
				id="gift-review-title"
				ref={headingRef}
				tabIndex={-1}
			>
				Check your gift for {name}
			</h3>
			<div className="flex flex-col gap-6 rounded-2xl bg-tint p-5 sm:flex-row sm:items-start">
				<div className="flex justify-center sm:w-44">
					<GiftWrapArt size={128} wrap={draft.wrap} />
				</div>
				<dl className="min-w-0 flex-1 space-y-4 text-sm">
					<div>
						<dt className="text-muted-foreground">For</dt>
						<dd className="font-semibold">{name}</dd>
					</div>
					<div>
						<dt className="text-muted-foreground">Inside</dt>
						<dd className="mt-1">
							<ReviewContents picked={picked} />
						</dd>
					</div>
					<div>
						<dt className="text-muted-foreground">Paper</dt>
						<dd>{BIRTHDAY_WRAP_LABELS[draft.wrap]}</dd>
					</div>
					<div>
						<dt className="text-muted-foreground">Note</dt>
						<dd className="whitespace-pre-line break-words">
							{draft.note.trim() || "No note"}
						</dd>
					</div>
					<div>
						<dt className="text-muted-foreground">Drops feed</dt>
						<dd>{draft.offFeed ? "Kept off" : "Shown"}</dd>
					</div>
				</dl>
			</div>
			<p className="text-muted-foreground text-sm">
				The items leave your inventory now and wait in the present. {name} sees
				a wrapped present and can unwrap it whenever they like. A sent gift
				cannot be taken back.
			</p>
			{error ? (
				<p className="text-destructive text-sm" role="alert">
					{error}
				</p>
			) : null}
			<div className="flex flex-wrap gap-2">
				<Button disabled={send.isPending} onClick={onBack} variant="outline">
					Back
				</Button>
				<Button disabled={!input || send.isPending} onClick={submit} size="lg">
					{send.isPending ? "Sending…" : "Send gift"}
				</Button>
			</div>
		</section>
	);
}
