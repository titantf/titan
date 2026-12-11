"use client";

import type {
	SantaEventView,
	SantaIncomingView,
	SantaPerson,
} from "@hype/contracts/secret-santa";
import { Avatar, AvatarImage } from "@hype/ui/components/avatar";
import { Button } from "@hype/ui/components/button";
import type { Route } from "next";
import Link from "next/link";
import type { CSSProperties, PointerEvent } from "react";
import { useEffect, useRef, useState } from "react";

import { ClassAvatarFallback } from "@/components/core/class-avatar";
import { useRefocusOnChange } from "@/hooks/use-refocus";
import { announce } from "@/lib/a11y";
import { smallAvatar } from "@/lib/avatar";

import { countdownText, countdownTo, utcStamp } from "./format";
import { GiftItem } from "./gift-builder";
import { ParcelArt } from "./parcel-art";
import type { SantaActions } from "./use-santa";

/** How far (px) the ribbon must be pulled to untie the parcel. */
const PULL_PX = 90;

/** A named player: avatar, name, and the profile link when it is public. */
export function PersonLine({
	person,
	className,
}: {
	person: SantaPerson;
	className?: string;
}) {
	const body = (
		<span className="inline-flex min-w-0 items-center gap-2">
			<Avatar className="size-8">
				<AvatarImage alt="" src={smallAvatar(person.avatar || undefined)} />
				<ClassAvatarFallback seed={person.name} />
			</Avatar>
			<span className="truncate font-bold">{person.name}</span>
		</span>
	);
	return person.profileHref ? (
		<Link
			className={`focus-visible:ring-ring rounded-md outline-none hover:underline focus-visible:ring-2 ${className ?? ""}`}
			href={person.profileHref as Route}
			prefetch={false}
		>
			{body}
		</Link>
	) : (
		<span className={className}>{body}</span>
	);
}

/**
 * Opening day: pull the ribbon end down (drag, or press the button) and the
 * parcel is untied. The request runs once; the lid lifts when it succeeds.
 * Under reduced motion the same button opens it with no movement.
 */
function UntieParcel({
	incoming,
	actions,
	onOpened,
}: {
	incoming: SantaIncomingView;
	actions: SantaActions;
	onOpened: () => void;
}) {
	const [pull, setPull] = useState(0);
	const [dragging, setDragging] = useState(false);
	const start = useRef<number | null>(null);
	const moved = useRef<boolean>(false);
	const pending = actions.open.isPending;
	const untie = () => {
		if (pending) {
			return;
		}
		actions.open.mutate(undefined, {
			onError: () => setPull(0),
			onSuccess: () => {
				announce("Your parcel is open. The items are in your inventory.");
				onOpened();
			},
		});
	};
	const onDown = (e: PointerEvent<HTMLButtonElement>) => {
		start.current = e.clientY;
		moved.current = false;
		setDragging(true);
		e.currentTarget.setPointerCapture(e.pointerId);
	};
	const onMove = (e: PointerEvent<HTMLButtonElement>) => {
		if (start.current === null) {
			return;
		}
		const distance = Math.max(0, e.clientY - start.current);
		moved.current = moved.current || distance > 6;
		setPull(Math.min(distance, PULL_PX * 1.3));
	};
	const onUp = () => {
		if (start.current === null) {
			return;
		}
		start.current = null;
		setDragging(false);
		if (pull >= PULL_PX) {
			untie();
		} else {
			setPull(0);
		}
	};
	return (
		<div className="sd-desk flex flex-col items-center rounded-2xl px-4 pt-6 pb-16">
			<p className="font-display text-2xl leading-none font-extrabold uppercase">
				Your parcel is ready
			</p>
			<p className="sd-desk-soft mt-2 max-w-sm text-center text-sm">
				Pull the ribbon to untie it. The items move to your inventory and you
				see who sent them.
			</p>
			<div className="relative mt-4 w-56 touch-none select-none">
				<ParcelArt className="w-full" paper={incoming.paper} />
				<button
					aria-label="Pull the ribbon to open your parcel"
					className="sd-ribbon focus-visible:ring-ring absolute top-[46%] left-1/2 -ml-5 flex w-10 cursor-grab flex-col items-center rounded-full outline-none focus-visible:ring-2 active:cursor-grabbing"
					data-dragging={dragging}
					disabled={pending}
					onClick={() => {
						// A drag ends with a click too: only a plain press unties here.
						if (!moved.current) {
							untie();
						}
					}}
					onPointerCancel={onUp}
					onPointerDown={onDown}
					onPointerMove={onMove}
					onPointerUp={onUp}
					style={{ transform: `translateY(${pull}px)` } as CSSProperties}
					type="button"
				>
					<svg aria-hidden="true" className="h-24 w-10" viewBox="0 0 40 96">
						<path
							d="M20 0 C14 22 26 40 20 66"
							fill="none"
							stroke="var(--sd-twine)"
							strokeLinecap="round"
							strokeWidth="5"
						/>
						<circle cx="20" cy="78" fill="var(--sd-wax)" r="14" />
						<path
							d="M14 74 L20 82 L26 74"
							fill="none"
							stroke="var(--sd-cream)"
							strokeLinecap="round"
							strokeLinejoin="round"
							strokeWidth="3"
						/>
					</svg>
				</button>
			</div>
			<Button
				className="mt-24"
				disabled={pending}
				onClick={untie}
				size="lg"
				variant="secondary"
			>
				{pending ? "Opening" : "Open your parcel"}
			</Button>
		</div>
	);
}

/** The opened parcel: who sent it, the card, the items in their quality frames. */
function Revealed({
	incoming,
	fresh,
}: {
	incoming: SantaIncomingView;
	fresh: boolean;
}) {
	const items = incoming.items ?? [];
	// Just opened: the parcel starts closed and the lid lifts once it is shown.
	const [lifted, setLifted] = useState(!fresh);
	useEffect(() => {
		setLifted(true);
	}, []);
	return (
		<div className="space-y-4">
			<div className="sd-desk relative flex flex-col items-center rounded-2xl px-4 pt-6 pb-14">
				<ul className="z-10 flex flex-wrap justify-center gap-3">
					{items.map((item, i) => (
						<li
							className={fresh ? "sd-rise w-24" : "w-24"}
							key={item.id}
							style={{ "--i": i } as CSSProperties}
						>
							<GiftItem item={item} onDesk />
						</li>
					))}
				</ul>
				<ParcelArt
					className="mt-2 w-44"
					open={lifted}
					paper={incoming.paper}
					sealed={false}
				/>
			</div>
			<div className="flex flex-wrap items-center gap-x-2 gap-y-1">
				<span className="text-muted-foreground">Your Secret Santa was</span>
				{incoming.santa ? <PersonLine person={incoming.santa} /> : null}
			</div>
			<p className="font-medium">
				Say thank you in your chat with them, on this page.
			</p>
			{incoming.card ? (
				<blockquote className="sd-sheet rounded-2xl p-5 font-medium whitespace-pre-wrap">
					{incoming.card}
				</blockquote>
			) : null}
			<p className="text-muted-foreground text-sm">
				{incoming.autoDelivered
					? "This parcel was delivered to your inventory after the open window ended."
					: "The items are in your inventory."}{" "}
				<Link
					className="text-brand-text focus-visible:ring-ring rounded-sm font-semibold outline-none hover:underline focus-visible:ring-2"
					href="/inventory"
				>
					Open inventory
				</Link>
			</p>
		</div>
	);
}

/**
 * The parcel for the viewer: on the shelf with its sender hidden until
 * opening day, then untied by hand, then shown with its sender.
 */
export function IncomingShelf({
	event,
	incoming,
	actions,
	now,
}: {
	event: SantaEventView;
	incoming: SantaIncomingView | null;
	actions: SantaActions;
	now: number;
}) {
	const [fresh, setFresh] = useState(false);
	const revealRef = useRef<HTMLFieldSetElement>(null);
	// Opening removes the button that had focus: move it to the opened gift.
	useRefocusOnChange(incoming?.state, revealRef);
	if (!incoming) {
		return (
			<p className="bg-tint text-muted-foreground rounded-2xl p-5">
				{event.relinked
					? "There is no parcel for you in this event."
					: "Gift submissions are closed. Parcels are being sorted; yours shows up here in a moment."}
			</p>
		);
	}
	if (incoming.state === "opened") {
		return (
			<fieldset
				aria-label="Your opened gift"
				className="focus-visible:ring-ring min-w-0 rounded-2xl outline-none focus-visible:ring-2"
				ref={revealRef}
				tabIndex={-1}
			>
				<Revealed fresh={fresh} incoming={incoming} />
			</fieldset>
		);
	}
	if (incoming.canOpen) {
		return (
			<UntieParcel
				actions={actions}
				incoming={incoming}
				onOpened={() => setFresh(true)}
			/>
		);
	}
	const left = countdownText(countdownTo(event.schedule.opensAt, now));
	return (
		<div className="sd-desk flex flex-col items-center rounded-2xl px-4 pt-6">
			<p className="font-display text-2xl leading-none font-extrabold uppercase">
				A parcel is waiting for you
			</p>
			<p className="sd-desk-soft mt-2 max-w-sm text-center text-sm">
				From: your Secret Santa. It opens on {utcStamp(event.schedule.opensAt)},
				in {left}.
			</p>
			<ParcelArt className="mt-3 w-52" paper={incoming.paper} />
		</div>
	);
}
