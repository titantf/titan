"use client";

import {
	SANTA_PAPER_LABELS,
	type SantaEventView,
	type SantaOutgoingView,
	type SantaViewer,
} from "@hype/contracts/secret-santa";
import { Button } from "@hype/ui/components/button";
import { useState } from "react";
import { ConfirmButton } from "@/components/core/confirm-button";
import { Credits, Num } from "@/components/core/num";
import { TodoMark } from "@/components/site/section-count";
import { useShownZone } from "@/hooks/use-viewer-zone";
import { toast } from "@/lib/toast";

import { givenText } from "./card-view";
import { stampText } from "./format";
import { GiftBuilder } from "./gift-builder";
import { GiftItem } from "./gift-item";
import { Note, Panel } from "./panel";
import { Parcel3D } from "./parcel-3d";
import { PersonLine } from "./person-line";
import { IncomingShelf } from "./shelf";
import type { SantaActions } from "./use-santa";

/** One line on where the viewer's gift is. */
function giftStatus(
	event: SantaEventView,
	viewer: SantaViewer,
	zone: string
): string {
	const out = viewer.outgoing;
	const name = viewer.recipient?.name;
	if (out?.state === "opened") {
		return givenText(viewer);
	}
	if (name) {
		return `It goes to ${name}, who has not opened it yet.`;
	}
	if (viewer.entry?.state === "matched") {
		return `You are matched. Who your gift goes to stays a secret until ${stampText(event.schedule.opensAt, zone)}.`;
	}
	return "Waiting for a match. You are matched as soon as another player puts a gift in.";
}

/** The parcel the viewer put in: its paper, items and card, and what can still be done. */
function OutgoingParcel({
	event,
	viewer,
	outgoing,
	actions,
	justWrapped,
	onChange,
}: {
	event: SantaEventView;
	viewer: SantaViewer;
	outgoing: SantaOutgoingView;
	actions: SantaActions;
	justWrapped: boolean;
	onChange: () => void;
}) {
	const zone = useShownZone();
	return (
		<div className="grid gap-5 sm:grid-cols-[11rem_1fr]">
			<div className="sd-desk flex items-end justify-center rounded-2xl px-3 pt-4 pb-2">
				<Parcel3D
					paper={outgoing.paper}
					phase={justWrapped ? "landed" : "still"}
					size={9}
				/>
			</div>
			<div className="min-w-0 space-y-4">
				<p className="font-medium" role="status">
					{giftStatus(event, viewer, zone)}
				</p>
				{viewer.recipient ? (
					<div className="flex flex-wrap items-center gap-x-2 gap-y-1">
						<span className="text-muted-foreground">You gave to</span>
						<PersonLine person={viewer.recipient} />
					</div>
				) : null}
				<p className="text-muted-foreground text-sm">
					Wrapped in {SANTA_PAPER_LABELS[outgoing.paper].toLowerCase()}.
					{outgoing.canChange
						? ` You can swap items until ${stampText(event.schedule.signupClosesAt, zone)}.`
						: ""}
					{outgoing.canUnwrap
						? " You can take it back until you are matched."
						: ""}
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
								busy={actions.unwrap.isPending}
								confirmLabel="Take it back"
								description="The items return to your inventory and you leave Secret Santa. You can join again with a new gift until joining closes."
								onConfirm={() =>
									actions.unwrap.mutate(undefined, {
										onSuccess: () =>
											toast.success(
												"Taken back. The items are in your inventory."
											),
									})
								}
								size="default"
								title="Take your gift back?"
								variant="ghost"
							>
								Take it back
							</ConfirmButton>
						) : null}
					</div>
				) : null}
			</div>
		</div>
	);
}

/** Why the viewer's gift came back, or null. */
function returnedText({ outgoing }: SantaViewer): string | null {
	switch (outgoing?.returnedReason) {
		case "solo":
			return "When joining closed there was nobody left to match you with, so your items are back in your inventory.";
		case "refused":
			return "Your gift could not be delivered, so its items are back in your inventory.";
		default:
			return null;
	}
}

function ReturnedNote({ viewer }: { viewer: SantaViewer }) {
	const text = returnedText(viewer);
	return text ? (
		<Note title="Your gift came back">
			<p>{text}</p>
		</Note>
	) : null;
}

/** Join: the short rules, then the gift builder. */
function JoinPanel({
	event,
	actions,
	onWrapped,
}: {
	event: SantaEventView;
	actions: SantaActions;
	onWrapped: () => void;
}) {
	const zone = useShownZone();
	return (
		<Panel
			aside={
				<p className="text-muted-foreground text-sm tabular-nums">
					<Num value={event.joinedCount} />{" "}
					{event.joinedCount === 1 ? "player has" : "players have"} joined
				</p>
			}
			title="Put in a gift"
		>
			<p className="mb-5 max-w-prose text-muted-foreground">
				Pick 1 to 5 items from your inventory, each worth more than{" "}
				<Credits cents={event.minItemValueCents} />. Once your gift is in, you
				are matched with another player who put one in. You open the gift you
				get on {stampText(event.schedule.opensAt, zone)}.
			</p>
			<GiftBuilder
				actions={actions}
				event={event}
				onWrapped={onWrapped}
				outgoing={null}
			/>
		</Panel>
	);
}

/**
 * Everything a signed-in player works with: put a gift in, see whether it is
 * matched, change it until joining closes, then open the gift they got.
 */
export function GiftDesk({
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
	const zone = useShownZone();
	const [editing, setEditing] = useState(false);
	const [justWrapped, setJustWrapped] = useState(false);
	const live =
		viewer.outgoing && viewer.outgoing.state !== "returned"
			? viewer.outgoing
			: null;
	const wrapped = () => {
		setEditing(false);
		setJustWrapped(true);
	};
	if (event.stage === "upcoming") {
		return (
			<Note title="Not open yet">
				<p>
					Joining opens on {stampText(event.schedule.signupOpensAt, zone)}. Come
					back then to put in a gift.
				</p>
			</Note>
		);
	}
	const opening = event.stage === "open" || event.stage === "done";
	const shelf =
		opening && (viewer.incoming || viewer.entry?.state === "matched") ? (
			<Panel
				aside={<TodoMark kinds={["santa-gift"]} />}
				title={
					event.stage === "done" ? "What you received" : "Your gift from Santa"
				}
			>
				<IncomingShelf
					actions={actions}
					event={event}
					incoming={viewer.incoming}
					now={now}
				/>
			</Panel>
		) : null;
	if (!live) {
		if (event.stage === "join") {
			return (
				<>
					<ReturnedNote viewer={viewer} />
					<JoinPanel actions={actions} event={event} onWrapped={wrapped} />
				</>
			);
		}
		return (
			<>
				{shelf}
				<ReturnedNote viewer={viewer} />
				{returnedText(viewer) ? null : (
					<Note title="Joining is closed">
						<p>
							<Num value={event.joinedCount} />{" "}
							{event.joinedCount === 1 ? "player" : "players"} joined in{" "}
							{event.year}. Secret Santa opens again on 1 December.
						</p>
					</Note>
				)}
			</>
		);
	}
	return (
		<>
			{shelf}
			<Panel title={opening ? "What you gave" : "Your gift"}>
				{editing && live.canChange ? (
					<>
						<GiftBuilder
							actions={actions}
							event={event}
							onWrapped={wrapped}
							outgoing={live}
						/>
						<Button
							className="mt-4"
							onClick={() => setEditing(false)}
							variant="ghost"
						>
							Keep the gift as it is
						</Button>
					</>
				) : (
					<OutgoingParcel
						actions={actions}
						event={event}
						justWrapped={justWrapped}
						onChange={() => {
							setJustWrapped(false);
							setEditing(true);
						}}
						outgoing={live}
						viewer={viewer}
					/>
				)}
			</Panel>
		</>
	);
}
