"use client";

import { useEffect, useRef } from "react";

import { Fireworks, showPlan } from "@/lib/fireworks";
import { LATE_MS, type Midnight, newYearLine } from "@/lib/new-year";

import { fitCanvas, readPalette } from "./new-year-canvas";

/**
 * One midnight's fireworks and confetti on a fixed, full-screen canvas, with a
 * line saying who it is for. Like the snow (seasonal/snowfall.tsx) it never
 * takes pointer events, sits under dialogs and toasts, and stands still while
 * the tab is hidden. `onDone` is called when the last spark is out.
 */
export function NewYearShow({
	midnight,
	onDone,
}: {
	midnight: Midnight;
	/** Must keep its identity: a new one starts the show again. */
	onDone: () => void;
}) {
	const ref = useRef<HTMLCanvasElement>(null);
	const { detail, title } = newYearLine(midnight);

	useEffect(() => {
		const canvas = ref.current;
		const ctx = canvas?.getContext("2d");
		if (!(canvas && ctx)) {
			onDone();
			return;
		}
		let frame = 0;
		let last = 0;
		let hiddenAt = 0;
		let palette = readPalette();

		const stage = fitCanvas(canvas, ctx);
		const show = new Fireworks(stage, showPlan(midnight.own, stage.phone));

		const draw = (time: number) => {
			show.step(time - last);
			last = time;
			show.draw(ctx, palette);
			if (show.over) {
				frame = 0;
				onDone();
				return;
			}
			frame = requestAnimationFrame(draw);
		};
		const start = () => {
			if (frame === 0 && !document.hidden) {
				last = performance.now();
				frame = requestAnimationFrame(draw);
			}
		};
		const stop = () => {
			cancelAnimationFrame(frame);
			frame = 0;
		};
		const onVisibility = () => {
			if (document.hidden) {
				hiddenAt = Date.now();
				stop();
			} else if (hiddenAt > 0 && Date.now() - hiddenAt > LATE_MS) {
				onDone(); // away too long: midnight is over
			} else {
				start();
			}
		};
		const onResize = () => show.resize(fitCanvas(canvas, ctx));

		// The colours change with light and dark.
		const themeObserver = new MutationObserver(() => {
			palette = readPalette();
		});
		themeObserver.observe(document.documentElement, {
			attributeFilter: ["class"],
			attributes: true,
		});

		start();
		window.addEventListener("resize", onResize);
		document.addEventListener("visibilitychange", onVisibility);
		return () => {
			stop();
			themeObserver.disconnect();
			window.removeEventListener("resize", onResize);
			document.removeEventListener("visibilitychange", onVisibility);
		};
	}, [midnight, onDone]);

	return (
		<div
			className="new-year-show pointer-events-none fixed inset-0 z-40"
			data-new-year-show=""
			data-season-decor=""
		>
			<div aria-hidden="true" className="h-full w-full">
				<canvas className="h-full w-full" ref={ref} />
			</div>
			{/* Above the phone's bar and its plus button. */}
			<div className="absolute inset-x-4 bottom-[calc(10rem+env(safe-area-inset-bottom))] flex justify-center md:bottom-8">
				<div
					className="new-year-line max-w-md rounded-3xl bg-popover px-6 py-3 text-center text-popover-foreground shadow-lg"
					role="status"
				>
					<p className="text-balance font-bold text-lg">{title}</p>
					<p className="text-balance text-muted-foreground text-sm">{detail}</p>
				</div>
			</div>
		</div>
	);
}
