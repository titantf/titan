"use client";

import { type BirthdayGift, knownWrap } from "@hype/contracts/birthday-gifts";
import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";
import Link from "next/link";
import { type CSSProperties, useEffect, useId, useRef, useState } from "react";

import {
	ItemReveal,
	QualityPill,
	RevealLine,
	revealTier,
} from "@/components/notify/item-reveal";
import { announce, prefersReducedMotion } from "@/lib/a11y";
import { qualityColor } from "@/lib/items";

import { GiftItemTile, GiftItemWithName } from "./gift-contents";
import { contentsSummary, giftErrorText } from "./gift-rules";
import { GiftWrapArt } from "./gift-wrap-art";
import { unwrapDelay } from "./wraps";

import "./birthday-gifts.css";

type Phase = "wrapped" | "opening" | "opened";

const wait = (ms: number) =>
	new Promise<void>((resolve) => {
		setTimeout(resolve, ms);
	});

/** The note that came with the gift, signed by the sender. */
function Note({ gift }: { gift: BirthdayGift }) {
	if (!gift.note) {
		return null;
	}
	return (
		<figure className="w-full rounded-2xl bg-tint px-4 py-3 text-left">
			<blockquote className="whitespace-pre-line break-words text-sm">
				{gift.note}
			</blockquote>
			<figcaption className="mt-1 text-muted-foreground text-xs">
				{gift.from.name}
			</figcaption>
		</figure>
	);
}

/** What came out of the present: the item reveal, or a grid of items. */
function Contents({ gift }: { gift: BirthdayGift }) {
	const { contents } = gift;
	if (!contents) {
		return null;
	}
	const [only] = contents.items;
	if (contents.items.length === 1 && only) {
		return (
			<div className="flex flex-col items-center gap-2">
				<div className="-my-6">
					<ItemReveal quality={only.quality} size={132}>
						<GiftItemTile item={only} size={132} />
					</ItemReveal>
				</div>
				<RevealLine className="flex flex-col items-center gap-1.5">
					<p
						className="font-display font-extrabold text-2xl leading-tight"
						style={{ color: qualityColor(only.quality) }}
					>
						{only.name}
					</p>
					<QualityPill quality={only.quality} />
				</RevealLine>
			</div>
		);
	}
	// Rarer copies land last, like the item-found window.
	const items = [...contents.items].sort(
		(a, b) => revealTier(a.quality) - revealTier(b.quality)
	);
	return (
		<div className="flex flex-col items-center gap-3">
			<GiftWrapArt size={72} state="opened" wrap={knownWrap(gift.wrap)} />
			<ul className="flex flex-wrap justify-center gap-2">
				{items.map((item, i) => (
					<li
						className="bgift-rise"
						key={item.id}
						style={{ "--i": i } as CSSProperties}
					>
						<GiftItemWithName item={item} size={64} />
					</li>
				))}
			</ul>
		</div>
	);
}

/**
 * Unwrapping a present. Clicking it (or Enter / Space on it) plays the
 * unwrap and asks the server to open it at the same time; the contents show
 * once both are done, through the item reveal. On an error the present stays wrapped and the reason shows under
 * it. A present that is already open shows its contents at once.
 */
export function PresentUnwrap({
	gift: initial,
	onOpen,
	onClose,
}: {
	gift: BirthdayGift;
	onOpen: () => Promise<BirthdayGift>;
	onClose: () => void;
}) {
	const alreadyOpen = initial.state === "opened" && initial.contents !== null;
	const [gift, setGift] = useState(initial);
	const [phase, setPhase] = useState<Phase>(alreadyOpen ? "opened" : "wrapped");
	const [error, setError] = useState<string | null>(null);
	const doneRef = useRef<HTMLButtonElement>(null);
	const errorId = useId();
	const wrap = knownWrap(gift.wrap);
	const from = gift.from.name || "a friend";

	// The present button is gone once open: keep keyboard focus in the dialog.
	useEffect(() => {
		if (phase === "opened" && !alreadyOpen) {
			doneRef.current?.focus();
		}
	}, [phase, alreadyOpen]);

	const unwrap = async () => {
		if (phase !== "wrapped") {
			return;
		}
		setError(null);
		setPhase("opening");
		try {
			const [opened] = await Promise.all([
				onOpen(),
				wait(unwrapDelay(prefersReducedMotion())),
			]);
			setGift(opened);
			setPhase("opened");
			if (opened.contents) {
				announce(
					`You unwrapped ${contentsSummary(opened.contents)} from ${from}.`
				);
			}
		} catch (failure) {
			setPhase("wrapped");
			setError(giftErrorText(failure));
		}
	};

	if (gift.state === "returned") {
		return (
			<div className="flex flex-col items-center gap-4 text-center">
				<GiftWrapArt size={120} state="wrapped" wrap={wrap} />
				<p className="text-sm">This gift went back to {from}.</p>
				<Button onClick={onClose}>Close</Button>
			</div>
		);
	}

	if (phase === "opened") {
		const items = (gift.contents?.items.length ?? 0) > 0;
		return (
			<div className="flex flex-col items-center gap-4 text-center">
				<Contents gift={gift} />
				<Note gift={gift} />
				<div className="flex flex-wrap justify-center gap-2">
					{items ? (
						<Button
							nativeButton={false}
							render={<Link href={"/inventory" as Route} />}
							variant="outline"
						>
							Open inventory
						</Button>
					) : null}
					<Button onClick={onClose} ref={doneRef}>
						Done
					</Button>
				</div>
			</div>
		);
	}

	const opening = phase === "opening";
	return (
		<div className="flex flex-col items-center gap-3 text-center">
			<button
				aria-busy={opening}
				aria-describedby={error ? errorId : undefined}
				aria-disabled={opening}
				aria-label={`Unwrap the present from ${from}`}
				className={cn(
					"rounded-3xl px-6 pt-8 pb-4 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
					opening ? "cursor-progress" : "cursor-pointer hover:bg-tint"
				)}
				onClick={unwrap}
				type="button"
			>
				<GiftWrapArt size={160} state={phase} wrap={wrap} />
			</button>
			<p className="text-muted-foreground text-sm" role="status">
				{opening ? "Unwrapping…" : "Click the present to unwrap it."}
			</p>
			{error ? (
				<p className="text-destructive text-sm" id={errorId} role="alert">
					{error}
				</p>
			) : null}
			<Button disabled={opening} onClick={onClose} variant="ghost">
				Later
			</Button>
		</div>
	);
}
