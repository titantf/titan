"use client";

import type {
	SantaEventView,
	SantaOutgoingView,
	SantaRecipientView,
	SantaViewer,
} from "@hype/contracts/secret-santa";
import { SANTA_PAPER_LABELS } from "@hype/contracts/secret-santa";
import { Button } from "@hype/ui/components/button";
import { useState } from "react";
import { ConfirmButton } from "@/components/core/confirm-button";
import { toast } from "@/lib/toast";

import { ChatThread } from "./chat-thread";
import { utcStamp } from "./format";
import { GiftBuilder, GiftItem } from "./gift-builder";
import { LikeChip } from "./likes-picker";
import { ParcelArt } from "./parcel-art";
import { IncomingShelf, PersonLine } from "./shelf";
import { Panel } from "./signup-desk";
import type { SantaActions } from "./use-santa";

/** The tag on the parcel: who you give to, their wish and what they like. */
function RecipientTag({ recipient }: { recipient: SantaRecipientView }) {
	return (
		<section
			aria-label="The player you give to"
			className="sd-tag relative py-5 pr-5 pl-9"
		>
			<span
				aria-hidden="true"
				className="sd-tag-hole absolute top-1/2 left-3 -mt-1.5 size-3 rounded-full"
			/>
			<p className="sd-sheet-soft font-semibold text-xs uppercase tracking-wide">
				You are Secret Santa for
			</p>
			<PersonLine className="mt-1.5 inline-flex text-lg" person={recipient} />
			{recipient.profileHref ? null : (
				<p className="sd-sheet-soft mt-1 text-xs">Their profile is private.</p>
			)}
			<p className="mt-3 whitespace-pre-wrap font-medium">
				{recipient.wish || "They left no wish note. Surprise them."}
			</p>
			{recipient.likes.length > 0 ? (
				<ul aria-label="What they like" className="mt-3 flex flex-wrap gap-1.5">
					{recipient.likes.map((like) => (
						<li className="min-w-0" key={`${like.kind}:${like.value}`}>
							<LikeChip like={like} />
						</li>
					))}
				</ul>
			) : null}
		</section>
	);
}

/** The wrapped parcel: its paper, items and card, and what can still be done. */
function WrappedParcel({
	event,
	outgoing,
	recipientName,
	actions,
	justWrapped,
	onChange,
}: {
	event: SantaEventView;
	outgoing: SantaOutgoingView;
	recipientName: string;
	actions: SantaActions;
	justWrapped: boolean;
	onChange: () => void;
}) {
	let status = "Your gift is final. It waits for opening day.";
	if (outgoing.state === "opened") {
		status = `${recipientName} opened your gift.`;
	} else if (outgoing.canUnwrap) {
		status = `You can change or unwrap it until ${utcStamp(event.schedule.giftDeadlineAt)}.`;
	} else if (outgoing.canChange) {
		status = `You can change it until ${utcStamp(event.schedule.finalAt)}. If you leave it, it goes as it is.`;
	}
	return (
		<div className="grid gap-5 sm:grid-cols-[11rem_1fr]">
			<div className="sd-desk flex items-end justify-center rounded-2xl px-3 pt-4">
				<ParcelArt
					className="w-full max-w-44"
					paper={outgoing.paper}
					wrapping={justWrapped}
				/>
			</div>
			<div className="min-w-0 space-y-4">
				<p className="text-muted-foreground text-sm">
					Wrapped in {SANTA_PAPER_LABELS[outgoing.paper].toLowerCase()} for{" "}
					<span className="font-semibold text-foreground">{recipientName}</span>
					. {status}
				</p>
				<ul className="grid grid-cols-3 gap-2 sm:grid-cols-5">
					{outgoing.items.map((item) => (
						<li key={item.id}>
							<GiftItem item={item} />
						</li>
					))}
				</ul>
				{outgoing.card ? (
					<blockquote className="sd-sheet whitespace-pre-wrap rounded-2xl p-4 font-medium text-sm">
						{outgoing.card}
					</blockquote>
				) : null}
				{outgoing.canChange ? (
					<div className="flex flex-wrap gap-2">
						<Button onClick={onChange} variant="outline">
							Change gift
						</Button>
						{outgoing.canUnwrap ? (
							<ConfirmButton
								confirmLabel="Unwrap"
								description="The items return to your inventory. Until you wrap a gift again, you have given nothing."
								disabled={actions.unwrap.isPending}
								onConfirm={() =>
									actions.unwrap.mutate(undefined, {
										onSuccess: () =>
											toast.success(
												"Unwrapped. The items are back in your inventory."
											),
									})
								}
								size="default"
								title="Unwrap your gift?"
								variant="ghost"
							>
								Unwrap
							</ConfirmButton>
						) : null}
					</div>
				) : null}
			</div>
		</div>
	);
}

function giftTitle(
	outgoing: SantaOutgoingView | null,
	editing: boolean,
	done: boolean
): string {
	if (done) {
		return "What you gave";
	}
	if (editing && outgoing) {
		return "Change your gift";
	}
	return outgoing ? "Your parcel" : "Wrap your gift";
}

/** The recipient changed: who the gift goes to now, and until when it can change. */
function RematchNote({
	event,
	recipientName,
	canChange,
}: {
	event: SantaEventView;
	recipientName: string;
	canChange: boolean;
}) {
	return (
		<p
			className="rounded-2xl bg-warning/10 px-4 py-3 font-medium"
			role="status"
		>
			Your first recipient did not take part. Your gift now goes to{" "}
			{recipientName}.
			{canChange
				? ` You can change it until ${utcStamp(event.schedule.finalAt)}; if you leave it, it goes as it is.`
				: ""}
		</p>
	);
}

/** The open chats, then the closed ones folded away. */
function Chats({ threads }: { threads: SantaViewer["threads"] }) {
	const open = threads.filter((t) => !t.closed);
	const closed = threads.filter((t) => t.closed);
	return (
		<>
			{open.map((thread) => (
				<ChatThread key={thread.id} thread={thread} />
			))}
			{closed.length > 0 ? (
				<details className="motion-details rounded-2xl bg-card p-4">
					<summary className="cursor-pointer rounded-md font-semibold outline-none focus-visible:ring-2 focus-visible:ring-ring">
						Earlier chats ({closed.length})
					</summary>
					<div className="mt-3 space-y-3">
						{closed.map((thread) => (
							<ChatThread key={thread.id} thread={thread} />
						))}
					</div>
				</details>
			) : null}
		</>
	);
}

/**
 * Everything a matched player works with: the tag of the player they give
 * to, the gift (builder or wrapped parcel), the parcel coming their way once
 * gifts are sorted, and the two chats.
 */
export function MatchedDesk({
	event,
	viewer,
	actions,
	now,
}: {
	event: SantaEventView;
	viewer: SantaViewer;
	actions: SantaActions;
	now: number;
}) {
	const [editing, setEditing] = useState(false);
	const [justWrapped, setJustWrapped] = useState(false);
	const live =
		viewer.outgoing && viewer.outgoing.state !== "returned"
			? viewer.outgoing
			: null;
	const { recipient } = viewer;
	const canBuild =
		event.stage === "wrap" && event.matched && (!live || editing);
	const canRebuild = Boolean(live?.canChange) && editing;
	const afterDeadline = ["final", "waiting", "open", "done"].includes(
		event.stage
	);
	const done = event.stage === "done";
	return (
		<div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
			<div className="min-w-0 space-y-4">
				{viewer.entry?.rematched && recipient ? (
					<RematchNote
						canChange={Boolean(live?.canChange)}
						event={event}
						recipientName={recipient.name}
					/>
				) : null}
				{afterDeadline ? (
					<Panel title={done ? "What you received" : "Your gift from Santa"}>
						<IncomingShelf
							actions={actions}
							event={event}
							incoming={viewer.incoming}
							now={now}
						/>
					</Panel>
				) : null}
				<Panel title={giftTitle(live, editing, done)}>
					{recipient && (canBuild || canRebuild) ? (
						<GiftBuilder
							actions={actions}
							event={event}
							onWrapped={() => {
								setEditing(false);
								setJustWrapped(true);
							}}
							outgoing={live}
							recipientName={recipient.name}
						/>
					) : null}
					{live && !editing ? (
						<WrappedParcel
							actions={actions}
							event={event}
							justWrapped={justWrapped}
							onChange={() => {
								setJustWrapped(false);
								setEditing(true);
							}}
							outgoing={live}
							recipientName={recipient?.name ?? "your recipient"}
						/>
					) : null}
					{editing ? (
						<Button
							className="mt-4"
							onClick={() => setEditing(false)}
							variant="ghost"
						>
							Keep the gift as it is
						</Button>
					) : null}
				</Panel>
			</div>
			<div className="min-w-0 space-y-4">
				{recipient ? <RecipientTag recipient={recipient} /> : null}
				<Chats threads={viewer.threads} />
			</div>
		</div>
	);
}
