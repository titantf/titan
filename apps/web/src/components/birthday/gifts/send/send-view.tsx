"use client";

import {
	BIRTHDAY_GIFT_WINDOW_DAYS,
	BIRTHDAY_SENT_PATH,
	type BirthdayFriend,
	type BirthdayFriendList,
	type BirthdayGift,
	type BirthdayGiftableItem,
	DEFAULT_BIRTHDAY_WRAP,
	knownWrap,
} from "@hype/contracts/birthday-gifts";
import { Alert, AlertDescription } from "@hype/ui/components/alert";
import { Button } from "@hype/ui/components/button";
import { Skeleton } from "@hype/ui/components/skeleton";
import type { Route } from "next";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { profileHref } from "@/components/core/user-chip";
import { QueryError } from "@/components/site/query-state";

import { sendTarget } from "../friend-rules";
import { contentsSummary, type GiftDraft } from "../gift-rules";
import { GiftWrapArt } from "../gift-wrap-art";
import { useBirthdayFriends } from "../use-birthday-friends";
import { FriendPicker, FriendSummary } from "./friend-picker";
import { GiftForm } from "./gift-form";
import { GiftReview } from "./gift-review";

const EMPTY_DRAFT: GiftDraft = {
	items: [],
	note: "",
	wrap: DEFAULT_BIRTHDAY_WRAP,
};

/** `?step=review` marks the review step, so Back and Forward move between steps. */
const REVIEW_STEP = "review";

interface SavedDraft {
	draft: GiftDraft;
	picked: BirthdayGiftableItem[];
}

const draftKey = (to: string) => `birthday-gift-draft:${to}`;

/** The draft for `to` kept in this tab, so a Back or Forward visit finds it. */
function loadDraft(to: string): SavedDraft | null {
	try {
		const raw = window.sessionStorage.getItem(draftKey(to));
		const saved = raw ? (JSON.parse(raw) as Partial<SavedDraft> | null) : null;
		return saved?.draft && Array.isArray(saved.draft.items) && saved.picked
			? { draft: saved.draft, picked: saved.picked }
			: null;
	} catch {
		return null;
	}
}

function saveDraft(to: string, saved: SavedDraft | null): void {
	try {
		if (saved) {
			window.sessionStorage.setItem(draftKey(to), JSON.stringify(saved));
		} else {
			window.sessionStorage.removeItem(draftKey(to));
		}
	} catch {
		// Storage off (private mode): the draft lives in this page view only.
	}
}

/** The current URL with `step` set or removed, for the history entry. */
function stepUrl(step: string | null): string {
	const url = new URL(window.location.href);
	if (step) {
		url.searchParams.set("step", step);
	} else {
		url.searchParams.delete("step");
	}
	return `${url.pathname}${url.search}`;
}

/** After sending: the present on its way, and where to go next. */
function SentNotice({ gift }: { gift: BirthdayGift }) {
	const ref = useRef<HTMLDivElement>(null);
	// The review that had focus is gone: land on the confirmation.
	useEffect(() => {
		ref.current?.focus();
	}, []);
	const name = gift.to.name || gift.to.steamId;
	return (
		<div
			className="flex flex-col items-center gap-4 rounded-2xl bg-tint p-6 text-center outline-none sm:flex-row sm:text-left"
			ref={ref}
			role="status"
			tabIndex={-1}
		>
			<GiftWrapArt size={112} wrap={knownWrap(gift.wrap)} />
			<div className="min-w-0 flex-1 space-y-2">
				<p className="font-semibold text-lg">
					Your gift is on its way to {name}
				</p>
				<p className="text-muted-foreground text-sm">
					{gift.contents ? `${contentsSummary(gift.contents)}, wrapped. ` : ""}
					They get a notification and a wrapped present to unwrap whenever they
					like. You'll be told when they open it.
				</p>
				<div className="flex flex-wrap justify-center gap-2 sm:justify-start">
					<Button
						nativeButton={false}
						render={<Link href={BIRTHDAY_SENT_PATH as Route} />}
						variant="outline"
					>
						Gift another friend
					</Button>
					<Button
						nativeButton={false}
						render={<Link href={profileHref(gift.to.steamId)} />}
						variant="ghost"
					>
						View {name}'s profile
					</Button>
				</div>
			</div>
		</div>
	);
}

/** Why the friend in `?to=` cannot get a gift from the viewer now. */
function Unavailable({
	friend,
	others,
}: {
	friend: BirthdayFriend | undefined;
	others: BirthdayFriend[];
}) {
	let message = `You can send a birthday gift to a friend on their birthday and for ${BIRTHDAY_GIFT_WINDOW_DAYS} days after it. This player is not one of them right now.`;
	if (friend?.sent) {
		message = `Your gift for ${friend.name} is already on its way. One gift per friend per birthday.`;
	} else if (friend) {
		message = `${friend.name} cannot receive a gift right now.`;
	}
	return (
		<div className="space-y-6">
			<Alert>
				<AlertDescription>{message}</AlertDescription>
			</Alert>
			<FriendPicker friends={others} title="Other friends with a birthday" />
		</div>
	);
}

/**
 * The birthday gift flow. Without `to`, the friends whose birthday window is
 * open, to pick from. With `to`, the steps for that friend: compose (items,
 * paper, note), review and send, then a confirmation. The review step is a
 * history entry (`?step=review`) and the draft is kept in this tab, so Back
 * and Forward move between the steps without losing what was picked.
 */
export function GiftSendView({
	to,
	initialFriends,
}: {
	to: string | null;
	initialFriends?: BirthdayFriendList;
}) {
	const friends = useBirthdayFriends({ initialData: initialFriends });
	// The friend the review opened with (null while composing).
	const [reviewing, setReviewing] = useState<BirthdayFriend | null>(null);
	const [draft, setDraft] = useState<GiftDraft>(EMPTY_DRAFT);
	const [picked, setPicked] = useState<BirthdayGiftableItem[]>([]);
	const [sent, setSent] = useState<BirthdayGift | null>(null);
	const [restored, setRestored] = useState(false);
	// This view added the review's history entry, so its Back can pop it.
	const pushedReview = useRef<boolean>(false);
	const step = useSearchParams().get("step");

	// After hydration: the draft this tab kept for this friend.
	useEffect(() => {
		if (to) {
			const saved = loadDraft(to);
			if (saved) {
				setDraft(saved.draft);
				setPicked(saved.picked);
			}
		}
		setRestored(true);
	}, [to]);

	useEffect(() => {
		if (to && restored && !sent) {
			saveDraft(to, { draft, picked });
		}
	}, [to, restored, sent, draft, picked]);

	const current = to
		? friends.data?.items.find((f) => f.steamId === to)
		: undefined;
	// Back and Forward: the URL says which step shows. A review with nothing
	// picked (a reload after the tab lost its draft) goes back to composing.
	useEffect(() => {
		if (!restored || sent) {
			return;
		}
		if (step !== REVIEW_STEP) {
			pushedReview.current = false;
			setReviewing(null);
		} else if (draft.items.length === 0) {
			window.history.replaceState(null, "", stepUrl(null));
		} else if (current?.canSend) {
			setReviewing((r) => r ?? current);
		}
	}, [step, restored, sent, draft.items.length, current]);

	if (sent) {
		return <SentNotice gift={sent} />;
	}
	if (!friends.data) {
		return friends.error ? (
			<QueryError
				error={friends.error}
				onRetry={() => friends.refetch()}
				title="Couldn't load your friends' birthdays"
			/>
		) : (
			<Skeleton className="h-40 rounded-2xl" />
		);
	}
	const all = friends.data.items;
	if (!to) {
		return <FriendPicker friends={all} />;
	}
	const friend = sendTarget(all, to, reviewing);
	if (!friend) {
		return (
			<Unavailable
				friend={all.find((f) => f.steamId === to)}
				others={all.filter((f) => f.steamId !== to)}
			/>
		);
	}

	return (
		<div className="space-y-6">
			<div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-tint p-3">
				<FriendSummary friend={friend} />
				<Button
					nativeButton={false}
					render={<Link href={BIRTHDAY_SENT_PATH as Route} />}
					size="sm"
					variant="ghost"
				>
					Pick another friend
				</Button>
			</div>
			{reviewing ? (
				<GiftReview
					draft={draft}
					friend={friend}
					onBack={() => {
						setReviewing(null);
						if (pushedReview.current) {
							pushedReview.current = false;
							window.history.back();
						} else {
							window.history.replaceState(null, "", stepUrl(null));
						}
					}}
					onSent={(gift) => {
						setSent(gift);
						setDraft(EMPTY_DRAFT);
						setPicked([]);
						saveDraft(friend.steamId, null);
						window.history.replaceState(null, "", stepUrl(null));
					}}
					picked={picked}
				/>
			) : (
				<GiftForm
					draft={draft}
					friendName={friend.name}
					onDraftChange={setDraft}
					onPickedChange={setPicked}
					onReview={() => {
						setReviewing(friend);
						pushedReview.current = true;
						window.history.pushState(null, "", stepUrl(REVIEW_STEP));
					}}
					picked={picked}
				/>
			)}
		</div>
	);
}
