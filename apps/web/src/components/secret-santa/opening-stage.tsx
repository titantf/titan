"use client";

import "./opening.css";

import { plainText } from "@hype/contracts/colour-codes";
import type { SantaPaper } from "@hype/contracts/secret-santa";
import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { RotateCcwIcon } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { announce, asksForReducedMotion } from "@/lib/a11y";
import { playSfx, revealSfxFor } from "@/lib/sfx";
import {
	BEAT_MS,
	beatHold,
	itemsOut,
	nextBeat,
	type OpeningBeat,
	parcelPhaseAt,
} from "./opening-beats";
import {
	GiftSummary,
	ItemRise,
	ItemTray,
	type OpenedGift,
	SenderReveal,
	ShareGiftButton,
} from "./opening-parts";
import { SantaGift3D } from "./santa-gift-3d";

/**
 * Reduced motion, or the site's Quiet look: no sequence, a plain fade. Low
 * performance mode plays it with the drawn parcel (`data-lite-plays`).
 */
function prefersCalm(): boolean {
	return asksForReducedMotion() || "quiet" in document.documentElement.dataset;
}

/** The sound and the screen reader line as a beat starts. */
function cueBeat(beat: OpeningBeat, gift: OpenedGift) {
	if (beat.kind === "lid") {
		playSfx("crateBurst", { volume: 0.7 });
	} else if (beat.kind === "item") {
		const item = gift.items[beat.index];
		if (item) {
			playSfx(revealSfxFor(item.quality));
			announce(`${item.quality} ${plainText(item.name)}`);
		}
	} else if (beat.kind === "sender") {
		playSfx("reveal", { pitch: 1.2 });
		if (gift.santa) {
			announce(`Your Secret Santa was ${gift.santa.name}.`);
		}
	}
}

/** The beats the parcel moves through, timed, with tap to hurry on. */
function useOpening(
	opened: OpenedGift | null,
	onOpen: () => Promise<OpenedGift | null>
) {
	const [beat, setBeat] = useState<OpeningBeat>(
		opened ? { kind: "summary" } : { kind: "ready" }
	);
	const [gift, setGift] = useState<OpenedGift | null>(opened);
	const [calm, setCalm] = useState(false);
	const shakeAt = useRef(0);
	// Timed beats move on by themselves; the shake waits for the answer.
	useEffect(() => {
		if (!gift) {
			return;
		}
		const hold =
			beat.kind === "shake"
				? Math.max(0, BEAT_MS.shake - (Date.now() - shakeAt.current))
				: beatHold(beat);
		if (hold === null) {
			return;
		}
		const timer = setTimeout(
			() => setBeat((b) => nextBeat(b, gift.items.length)),
			hold
		);
		return () => clearTimeout(timer);
	}, [beat, gift]);
	useEffect(() => {
		if (gift && !calm) {
			cueBeat(beat, gift);
		}
	}, [beat, gift, calm]);
	const shake = () => {
		shakeAt.current = Date.now();
		setBeat({ kind: "shake" });
	};
	const start = async () => {
		const quiet = prefersCalm();
		setCalm(quiet);
		shake();
		if (!quiet) {
			playSfx("crateRattle");
		}
		const result = await onOpen();
		if (!result) {
			setBeat({ kind: "ready" });
			return;
		}
		setGift(result);
		if (quiet) {
			setBeat({ kind: "summary" });
		}
	};
	const replay = () => {
		setCalm(false);
		shake();
		playSfx("crateRattle");
	};
	/** A tap: on to the next beat (never past a shake that has no answer yet). */
	const hurry = () => {
		if (gift && beat.kind !== "ready" && beat.kind !== "shake") {
			setBeat(nextBeat(beat, gift.items.length));
		}
	};
	const skip = () => setBeat({ kind: "summary" });
	return { beat, calm, gift, hurry, replay, skip, start };
}

/** The stage while the parcel is still on it. */
function Scene({
	beat,
	gift,
	paper,
	pending,
	onStart,
	onHurry,
}: {
	beat: OpeningBeat;
	gift: OpenedGift | null;
	paper: SantaPaper;
	pending: boolean;
	onStart: () => void;
	onHurry: () => void;
}) {
	const items = gift?.items ?? [];
	const ready = beat.kind === "ready";
	const rising = beat.kind === "item" ? items[beat.index] : undefined;
	// Live 3D: the canvas reaches past the parcel's square so the item can
	// rise out of it as its model; the name stays above as text (#1261).
	const [live, setLive] = useState(false);
	const parcel = (
		<SantaGift3D
			canvasClassName="-bottom-[20%] -left-[31.5%] h-[163%] w-[163%]"
			className="[--p3-size:11rem] sm:[--p3-size:14rem]"
			framing="stage"
			item={rising ?? null}
			onLive={setLive}
			paper={paper}
			phase={parcelPhaseAt(beat)}
		/>
	);
	return (
		<div className="relative flex min-h-[25rem] flex-col items-center justify-between px-4 pt-5 pb-4 sm:min-h-[30rem]">
			{ready ? null : (
				<button
					aria-label="Go faster"
					className="absolute inset-0 z-10 cursor-pointer rounded-2xl outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
					onClick={onHurry}
					type="button"
				/>
			)}
			<div className="min-h-14">
				<ItemTray count={itemsOut(beat, items.length)} items={items} />
			</div>
			<div className="flex flex-1 items-end justify-center">
				{rising ? (
					<ItemRise artless={live} item={rising} key={rising.id} />
				) : null}
				{beat.kind === "sender" && gift ? (
					<SenderReveal card={gift.card} santa={gift.santa} />
				) : null}
			</div>
			<div
				className={cn(
					"transition-opacity duration-500",
					beat.kind === "sender" ? "opacity-30" : null
				)}
			>
				{/* One button for every beat: a second place in the tree would
				    build the 3D parcel again in the middle of the opening. */}
				<button
					aria-label={ready ? "Open your gift" : "Your gift"}
					className="rounded-3xl outline-none focus-visible:ring-2 focus-visible:ring-ring"
					disabled={pending || !ready}
					onClick={onStart}
					type="button"
				>
					{parcel}
				</button>
			</div>
		</div>
	);
}

/**
 * Opening day: the wrapped parcel shakes, the ribbon comes off, the lid
 * pops, the items rise one by one, then the sender is revealed and a
 * summary stays to share. Tap to hurry, Skip to jump to the end. Reduced
 * motion (or the Quiet look) fades straight to the summary. `onOpen` is the
 * real open request (or a staff preview); null means it failed and the
 * parcel stays wrapped. `opened`: already opened, start on the summary.
 */
export function OpeningStage({
	paper,
	year,
	opened,
	onOpen,
	pending = false,
	footer,
	label = "Your gift from Santa",
	readyHint = "Or tap the parcel. The items move to your inventory.",
}: {
	paper: SantaPaper;
	year: number;
	opened: OpenedGift | null;
	onOpen: () => Promise<OpenedGift | null>;
	pending?: boolean;
	/** Under the summary's buttons: where the items went. */
	footer?: ReactNode;
	label?: string;
	/** Next to the open button, before the tap. */
	readyHint?: string;
}) {
	const { beat, calm, gift, hurry, replay, skip, start } = useOpening(
		opened,
		onOpen
	);
	const done = beat.kind === "summary" && gift;
	const playing = beat.kind !== "ready" && !done;
	return (
		<section aria-label={label} className="space-y-4">
			<div
				className="sd-desk sd-stage dark overflow-hidden rounded-2xl"
				data-lite-plays={playing ? "" : undefined}
			>
				{done ? (
					<GiftSummary gift={gift} year={year} />
				) : (
					<Scene
						beat={beat}
						gift={gift}
						onHurry={hurry}
						onStart={start}
						paper={paper}
						pending={pending}
					/>
				)}
			</div>
			{done ? (
				<div className="space-y-3">
					<div className="flex flex-wrap gap-2">
						<ShareGiftButton santa={gift.santa} />
						{calm ? null : (
							<Button onClick={replay} type="button" variant="outline">
								<RotateCcwIcon />
								Watch the opening again
							</Button>
						)}
					</div>
					{footer}
				</div>
			) : (
				<OpeningControls
					beat={beat}
					hint={readyHint}
					onSkip={skip}
					onStart={start}
					pending={pending}
				/>
			)}
		</section>
	);
}

/** Under the stage: the open button first, then Skip while it plays. */
function OpeningControls({
	beat,
	hint,
	pending,
	onStart,
	onSkip,
}: {
	beat: OpeningBeat;
	hint: string;
	pending: boolean;
	onStart: () => void;
	onSkip: () => void;
}) {
	if (beat.kind === "ready") {
		return (
			<div className="flex flex-wrap items-center gap-3">
				<Button busy={pending} onClick={onStart} size="lg" type="button">
					Open your gift
				</Button>
				<p className="text-muted-foreground text-sm">{hint}</p>
			</div>
		);
	}
	return (
		<div className="flex flex-wrap items-center gap-3">
			<Button
				disabled={beat.kind === "shake"}
				onClick={onSkip}
				type="button"
				variant="outline"
			>
				Skip to the end
			</Button>
			<p
				aria-live="polite"
				className="text-muted-foreground text-sm"
				role="status"
			>
				{beat.kind === "shake" ? "Opening" : "Tap the stage to go faster."}
			</p>
		</div>
	);
}
