"use client";

import { Button } from "@hype/ui/components/button";
import {
	type CSSProperties,
	type ReactNode,
	useCallback,
	useEffect,
	useRef,
	useState,
	useSyncExternalStore,
} from "react";
import { createPortal } from "react-dom";

import { playSfx, revealSfxFor } from "@/lib/sfx";

import { BrandCard } from "./brand-card";
import { BrandCardArt } from "./brand-card-art";
import { MATERIALS, TITAN_BLUE } from "./parts";
import type { BrandCardSpec } from "./spec";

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

const noopSubscribe = () => () => undefined;

function useIsClient(): boolean {
	return useSyncExternalStore<boolean>(
		noopSubscribe,
		() => true,
		() => false
	);
}

function wantsCalm(): boolean {
	return (
		"quiet" in document.documentElement.dataset ||
		window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true
	);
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
	const isClient = useIsClient();
	const [shown, setShown] = useState<(RevealOptions & { id: number }) | null>(
		null
	);
	const seq = useRef(0);
	const reveal = useCallback((opts: RevealOptions) => {
		seq.current += 1;
		setShown({ ...opts, id: seq.current });
	}, []);
	const layer =
		isClient && shown
			? createPortal(
					<RevealLayer
						key={shown.id}
						onClose={() => setShown(null)}
						opts={shown}
					/>,
					document.body
				)
			: null;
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
	const [leaving, setLeaving] = useState(false);
	const done = useRef<HTMLButtonElement>(null);
	const close = useCallback(() => {
		setLeaving(true);
		window.setTimeout(onClose, 200);
	}, [onClose]);

	useEffect(() => {
		done.current?.focus({ preventScroll: true });
		const timer = window.setTimeout(
			() => playSfx(revealSfxFor(opts.quality ?? "Legendary")),
			calm ? 0 : TURNED_MS - 300
		);
		const onKey = (e: KeyboardEvent) => {
			if (e.key === "Escape") {
				close();
			}
		};
		window.addEventListener("keydown", onKey);
		return () => {
			window.clearTimeout(timer);
			window.removeEventListener("keydown", onKey);
		};
	}, [calm, close, opts.quality]);

	return (
		// biome-ignore lint/a11y/useKeyWithClickEvents: Esc and the Done button close it from the keyboard.
		// biome-ignore lint/a11y/noNoninteractiveElementInteractions: a click anywhere on the backdrop closes it, like Done.
		<div
			aria-label={opts.title}
			aria-modal="true"
			className="bcr"
			data-calm={calm ? "" : undefined}
			data-leaving={leaving ? "" : undefined}
			onClick={close}
			role="dialog"
			style={{ "--bcr-tint": tintOf(opts.spec) } as CSSProperties}
		>
			<div className="bcr-stage">
				<div className="bcr-card">
					<div className="bcr-flip">
						<div className="bcr-face bcr-back">
							<BrandCardArt
								className="size-full"
								face="back"
								spec={opts.spec}
							/>
						</div>
						<div className="bcr-face">
							<BrandCard pose="flat" spec={opts.spec} />
						</div>
					</div>
				</div>
				<div className="bcr-words" role="status">
					<p className="bcr-title">{opts.title}</p>
					{opts.line ? <p className="bcr-line">{opts.line}</p> : null}
				</div>
				<Button
					className="bcr-words"
					onClick={close}
					ref={done}
					size="lg"
					variant="secondary"
				>
					Done
				</Button>
			</div>
		</div>
	);
}
