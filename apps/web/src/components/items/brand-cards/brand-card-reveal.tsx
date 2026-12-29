"use client";

import {
	type ReactNode,
	useCallback,
	useEffect,
	useRef,
	useState,
} from "react";
import { RevealWindow } from "@/components/unbox/reveal-window";
import { prefersReducedMotion } from "@/lib/a11y";
import { playSfx, revealSfxFor } from "@/lib/sfx";
import { BrandCard } from "./brand-card";
import { BrandCardArt } from "./brand-card-art";
import { MATERIALS, TITAN_BLUE } from "./parts";
import type { BrandCardSpec } from "./spec";

import "@/brand-cards.css";

export interface RevealOptions {
	/** One line under it, e.g. who it was sent to. */
	line?: string;
	/** The item's quality, for the reveal sound. */
	quality?: string | null;
	spec: BrandCardSpec;
	/** The big words under the card, e.g. "$25 added". */
	title: string;
}

/** When the card has turned face up (bcr-turn: 640ms delay + most of 1s). */
const TURNED_MS = 1100;

function wantsCalm(): boolean {
	return "quiet" in document.documentElement.dataset || prefersReducedMotion();
}

/** The light behind the card, from its material. */
function tintOf(spec: BrandCardSpec): string {
	return spec.kind === "plus" ? TITAN_BLUE : MATERIALS[spec.material].stops[1];
}

/**
 * The moment a Titan+ pass or gift card is bought as a gift or redeemed: the
 * card rises face down (the Titan mark on ink), turns over to its face, and
 * the words come in under it. Click, Esc or Done closes it. Reduced motion
 * and the Quiet look fade the face in instead. Call `reveal` from a
 * mutation's onSuccess and render `layer` once. Styles: brand-cards.css.
 */
export function useBrandReveal(): {
	reveal: (opts: RevealOptions) => void;
	layer: ReactNode;
} {
	const [shown, setShown] = useState<(RevealOptions & { id: number }) | null>(
		null
	);
	const seq = useRef(0);
	const reveal = useCallback((opts: RevealOptions) => {
		seq.current += 1;
		setShown({ ...opts, id: seq.current });
	}, []);
	const layer = shown ? (
		<RevealLayer key={shown.id} onClose={() => setShown(null)} opts={shown} />
	) : null;
	return { layer, reveal };
}

function RevealLayer({
	opts,
	onClose,
}: {
	opts: RevealOptions;
	onClose: () => void;
}) {
	const [calm] = useState(wantsCalm);

	useEffect(() => {
		const timer = window.setTimeout(
			() => playSfx(revealSfxFor(opts.quality ?? "Legendary")),
			calm ? 0 : TURNED_MS - 300
		);
		return () => window.clearTimeout(timer);
	}, [calm, opts.quality]);

	return (
		<RevealWindow
			calm={calm}
			line={opts.line}
			onClose={onClose}
			tint={tintOf(opts.spec)}
			title={opts.title}
		>
			<div className="bcr-card">
				<div className="bcr-flip">
					<div className="bcr-face bcr-back">
						<BrandCardArt className="size-full" face="back" spec={opts.spec} />
					</div>
					<div className="bcr-face">
						<BrandCard pose="flat" spec={opts.spec} />
					</div>
				</div>
			</div>
		</RevealWindow>
	);
}
