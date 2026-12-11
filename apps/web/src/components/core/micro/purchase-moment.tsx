"use client";

import type { CSSProperties, ReactNode } from "react";
import { useCallback, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";

import { playSfx } from "@/lib/sfx";
import type { CoinFlight } from "./purchase-coins";
import {
	clampCenterX,
	coinCount,
	placeChipY,
	seedCoins,
} from "./purchase-coins";

export interface CelebrateOptions {
	/** A big buy (Titan+, bundles, top rarities): more coins and a ring. */
	big?: boolean;
	/** Where the moment starts: usually the buy button. */
	from?: HTMLElement | null;
	/** Floats up in a chip and is announced, e.g. "Bought: Team Captain". */
	label?: string;
	/** The word on the stamp. Default "Purchased". */
	stamp?: string;
}

interface Burst {
	big: boolean;
	calm: boolean;
	/** Where the chip and stamp sit, kept inside the viewport. */
	chipX: number;
	chipY: number;
	coins: CoinFlight[];
	/** The stamp's type size, from the button's height. */
	fontSize: number;
	id: number;
	label?: string;
	stamp: string;
	stampX: number;
	x: number;
	y: number;
}

const noopSubscribe = () => () => undefined;

/** True once hydrated, so the portal never renders on the server. */
function useIsClient(): boolean {
	return useSyncExternalStore<boolean>(
		noopSubscribe,
		() => true,
		() => false
	);
}

/** Reduced motion or the Quiet look: a stamp and a chip, nothing flies. */
function wantsCalm(): boolean {
	return (
		"quiet" in document.documentElement.dataset ||
		window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true
	);
}

/** Where one moment plays, measured from the button it starts at. */
function makeBurst(opts: CelebrateOptions, id: number): Burst {
	const big = opts.big ?? false;
	const calm = wantsCalm();
	const el = opts.from?.isConnected ? opts.from : null;
	const box = el?.getBoundingClientRect();
	const r = box && box.width > 0 && box.height > 0 ? box : null;
	const vw = window.innerWidth;
	const x = r ? r.left + r.width / 2 : vw / 2;
	const y = r ? r.top + r.height / 2 : window.innerHeight * 0.5;
	const h = r ? r.height : 36;
	const fontSize = Math.round(Math.min(20, Math.max(11, h * 0.38)));
	return {
		big,
		calm,
		// Chips are at most 20rem wide; the stamp about 11rem.
		chipX: clampCenterX(x, vw, 160),
		// Above the button and its stamp (below them near the top of the screen).
		chipY: placeChipY(y, Math.max(h / 2, fontSize * 1.3)),
		coins: calm ? [] : seedCoins(coinCount(big), { big }),
		fontSize,
		id,
		label: opts.label,
		stamp: opts.stamp ?? "Purchased",
		stampX: clampCenterX(x, vw, 90),
		x,
		y,
	};
}

/**
 * The moment a purchase goes through: credit coins spray up from the buy
 * button and fall away, a "Purchased" stamp slams down over it and a chip
 * with what was bought floats up, with a ka-ching. `big` throws more coins,
 * rings the button in the accent gradient and plays the fanfare. Call
 * `celebrate` from a mutation's onSuccess (never on click) and render
 * `layer` once in the component. Styles: purchase.css (`buy-`).
 */
export function usePurchaseMoment(): {
	celebrate: (opts?: CelebrateOptions) => void;
	layer: ReactNode;
} {
	const isClient = useIsClient();
	const [bursts, setBursts] = useState<Burst[]>([]);
	const [said, setSaid] = useState<{ id: number; text: string } | null>(null);
	const seq = useRef(0);

	const celebrate = useCallback((opts: CelebrateOptions = {}) => {
		if (typeof window === "undefined") {
			return;
		}
		seq.current += 1;
		const id = seq.current;
		const burst = makeBurst(opts, id);
		const { big } = burst;
		playSfx(big ? "purchaseBig" : "purchase");
		// A double purchase stacks, but never more than a few at once.
		setBursts((list) => [...list.slice(-2), burst]);
		if (opts.label) {
			setSaid({ id, text: opts.label });
		}
		window.setTimeout(
			() => setBursts((list) => list.filter((b) => b.id !== id)),
			big ? 2400 : 2100
		);
	}, []);

	const layer = isClient
		? createPortal(
				<div className="buy-layer">
					<div aria-hidden="true" className="buy-fx">
						{bursts.map((b) => (
							<BurstView burst={b} key={b.id} />
						))}
					</div>
					<div aria-live="polite" className="sr-only" role="status">
						{said ? <span key={said.id}>{said.text}</span> : null}
					</div>
				</div>,
				document.body
			)
		: null;

	return { celebrate, layer };
}

function BurstView({ burst: b }: { burst: Burst }) {
	const at = { "--x": `${b.x}px`, "--y": `${b.y}px` } as CSSProperties;
	return (
		<div data-big={b.big ? "" : undefined} data-calm={b.calm ? "" : undefined}>
			{b.big && !b.calm ? (
				<>
					<span className="buy-ring" style={at} />
					<span className="buy-ring" data-late="" style={at} />
				</>
			) : null}
			{b.coins.length > 0 ? (
				<span className="buy-burst" style={at}>
					{b.coins.map((c, i) => (
						<span
							className="buy-coin-x"
							// biome-ignore lint/suspicious/noArrayIndexKey: a fixed set of coins
							key={i}
							style={
								{
									"--d": `${c.durationMs}ms`,
									"--delay": `${c.delayMs}ms`,
									"--dx": `${c.dx}px`,
								} as CSSProperties
							}
						>
							<span
								className="buy-coin-y"
								style={
									{
										"--land": `${c.land}px`,
										"--peak": `${c.peak}px`,
									} as CSSProperties
								}
							>
								<span
									className="buy-coin"
									data-flying=""
									style={
										{
											"--s": `${c.size}px`,
											"--spin": `${c.spin}deg`,
											"--tilt": `${c.tilt}deg`,
										} as CSSProperties
									}
								/>
							</span>
						</span>
					))}
				</span>
			) : null}
			<span
				className="buy-stamp-at"
				style={
					{
						"--fs": `${b.fontSize}px`,
						"--x": `${b.stampX}px`,
						"--y": `${b.y}px`,
					} as CSSProperties
				}
			>
				<span className="buy-stamp">
					<svg
						aria-hidden="true"
						className="buy-stamp-tick"
						fill="none"
						viewBox="0 0 16 16"
					>
						<path d="M2.5 8.6 6.2 12.2 13.5 4" pathLength={1} />
					</svg>
					{b.stamp}
				</span>
			</span>
			{b.label ? (
				<span
					className="buy-chip"
					data-big={b.big ? "" : undefined}
					style={
						{
							"--x": `${b.chipX}px`,
							"--y": `${b.chipY}px`,
						} as CSSProperties
					}
				>
					<span
						className="buy-coin"
						style={{ "--s": "16px" } as CSSProperties}
					/>
					<span className="buy-chip-text">{b.label}</span>
				</span>
			) : null}
		</div>
	);
}
