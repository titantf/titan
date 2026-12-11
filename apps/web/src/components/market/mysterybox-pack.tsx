"use client";

import { plainText } from "@hype/contracts/colour-codes";
import { cn } from "@hype/ui/lib/utils";
import type { RefObject } from "react";
import { useLayoutEffect, useRef } from "react";

import { RollingNumber } from "@/components/core/micro/rolling-number";
import { playSfx } from "@/lib/sfx";

import { ItemImage } from "./item-tile";
import type { StakeItem } from "./types";

/** How long the box takes to close, tape and stamp (`.pack-box` in arcade-box.css). */
export const SEAL_MS = 1500;
const FLIGHT_MS = 460;
/** From this many items the box packs them tighter. */
const DENSE_FROM = 19;

/** No travel: reduced motion or the Quiet look. */
export function stillPage() {
	return (
		window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
		document.documentElement.hasAttribute("data-quiet")
	);
}

/**
 * The mystery box while it is being packed: an open box seen from above,
 * with the picked items inside. An item picked in the inventory flies from
 * where it was (`origins`, filled by the picker on click) into its place,
 * and the box takes it with a thump. Clicking an item in the box takes it
 * out again. `sealed`: the flaps close, tape runs across and the mark is
 * stamped on. Reduced motion and the Quiet look: nothing flies.
 */
export function PackingBox({
	entries,
	max,
	sealed,
	onRemove,
	origins,
}: {
	entries: StakeItem[];
	max: number;
	sealed: boolean;
	onRemove: (id: string) => void;
	/** Where each newly picked item was on screen. */
	origins: RefObject<Map<string, DOMRect>>;
}) {
	const box = useRef<HTMLDivElement>(null);
	const slots = useRef(new Map<string, HTMLElement>());

	// After every render: a newly picked item has its place in the box now.
	useLayoutEffect(() => {
		const waiting = origins.current;
		if (waiting.size === 0) {
			return;
		}
		const still = stillPage();
		for (const [id, from] of waiting) {
			const el = slots.current.get(id);
			if (!el || still) {
				continue;
			}
			const to = el.getBoundingClientRect();
			const dx = from.left + from.width / 2 - (to.left + to.width / 2);
			const dy = from.top + from.height / 2 - (to.top + to.height / 2);
			const scale = to.width > 0 ? from.width / to.width : 1;
			el.setAttribute("data-flying", "");
			const flight = el.animate(
				[
					{ transform: `translate(${dx}px, ${dy}px) scale(${scale})` },
					{
						offset: 0.55,
						transform: `translate(${dx * 0.45}px, ${dy * 0.45 - 46}px) scale(${((scale + 1) / 2) * 1.14})`,
					},
					{ offset: 0.9, transform: "translate(0, 0) scale(0.9)" },
					{ transform: "none" },
				],
				{ duration: FLIGHT_MS, easing: "cubic-bezier(0.3, 0.1, 0.3, 1)" }
			);
			flight.onfinish = () => {
				el.removeAttribute("data-flying");
				playSfx("tick", { volume: 0.6 });
				const target = box.current;
				if (target) {
					// Restart the thump when items land in quick succession.
					target.removeAttribute("data-thump");
					target.getBoundingClientRect();
					target.setAttribute("data-thump", "");
				}
			};
		}
		waiting.clear();
	});

	return (
		<div className="space-y-2">
			<p className="text-sm font-medium">
				Packed <RollingNumber value={entries.length} />/{max}
			</p>
			<div className="px-1 py-2">
				<div
					className="pack-box z-10"
					data-sealed={sealed ? "" : undefined}
					onAnimationEnd={(event) => {
						if (event.target === event.currentTarget) {
							event.currentTarget.removeAttribute("data-thump");
						}
					}}
					ref={box}
				>
					<div className="pack-inside">
						{entries.length === 0 ? (
							<p className="py-5 text-center text-sm text-white/60">
								Pick items from your inventory to pack them in.
							</p>
						) : (
							<ul
								className={cn(
									"grid gap-1.5",
									entries.length >= DENSE_FROM ? "grid-cols-8" : "grid-cols-6"
								)}
							>
								{entries.map((entry) => (
									<li key={entry.id}>
										<button
											aria-label={`Take ${plainText(entry.item.name)} out of the box`}
											className="pack-slot w-full transition-transform outline-none hover:scale-105 focus-visible:ring-2 focus-visible:ring-white active:scale-95"
											disabled={sealed}
											onClick={() => onRemove(entry.id)}
											ref={(el) => {
												if (el) {
													slots.current.set(entry.id, el);
												} else {
													slots.current.delete(entry.id);
												}
											}}
											title="Take out"
											type="button"
										>
											<ItemImage item={entry.item} />
										</button>
									</li>
								))}
							</ul>
						)}
					</div>
					<span aria-hidden="true" className="pack-lid" data-at="top" />
					<span aria-hidden="true" className="pack-lid" data-at="bottom" />
					<span aria-hidden="true" className="pack-tape" />
					<span aria-hidden="true" className="pack-mark">
						?
					</span>
				</div>
			</div>
		</div>
	);
}

/** The small box of a mystery box for sale. It shakes while it is bought. */
export function BoxArt({ shaking = false }: { shaking?: boolean }) {
	return (
		<div
			aria-hidden="true"
			className="box-art"
			data-shaking={shaking ? "" : undefined}
		>
			<span>?</span>
		</div>
	);
}
