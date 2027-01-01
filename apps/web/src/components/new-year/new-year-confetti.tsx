"use client";

import { useEffect, useRef } from "react";

import { ConfettiFall } from "@/lib/confetti-fall";

import { fitCanvas, readPalette } from "./new-year-canvas";

/** Milliseconds between two pictures: 30 a second, as the snow (#1819). */
const FRAME_MS = 1000 / 30;

/**
 * Light confetti over every page while the New Year look is on, on a fixed,
 * full-screen canvas. Like the snow (seasonal/snowfall.tsx) it never takes
 * pointer events, sits under menus, dialogs and toasts, and rests while the tab
 * is hidden and while a game draws its own weather (`data-game-on` on <html>).
 * The fireworks of a midnight play on top of it.
 */
export function NewYearConfetti() {
	const ref = useRef<HTMLCanvasElement>(null);

	useEffect(() => {
		const canvas = ref.current;
		const ctx = canvas?.getContext("2d");
		if (!(canvas && ctx)) {
			return;
		}
		const root = document.documentElement;
		const fall = new ConfettiFall(fitCanvas(canvas, ctx));
		let palette = readPalette();
		let frame = 0;
		let last = 0;

		const tick = (time: number) => {
			frame = requestAnimationFrame(tick);
			// A few ms early is on time: screens do not tick at exactly 30 or 60.
			if (time - last >= FRAME_MS - 4) {
				fall.step(time - last);
				last = time;
				fall.draw(ctx, palette);
			}
		};
		const stop = () => {
			cancelAnimationFrame(frame);
			frame = 0;
		};
		const update = () => {
			if (root.hasAttribute("data-game-on")) {
				stop();
				ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
			} else if (document.hidden) {
				stop();
			} else if (frame === 0) {
				last = performance.now();
				frame = requestAnimationFrame(tick);
			}
		};
		const onResize = () => fall.resize(fitCanvas(canvas, ctx));

		// The colours change with light and dark.
		const themeObserver = new MutationObserver(() => {
			palette = readPalette();
		});
		themeObserver.observe(root, { attributeFilter: ["class"] });
		const gameObserver = new MutationObserver(update);
		gameObserver.observe(root, { attributeFilter: ["data-game-on"] });

		update();
		window.addEventListener("resize", onResize);
		document.addEventListener("visibilitychange", update);
		return () => {
			stop();
			themeObserver.disconnect();
			gameObserver.disconnect();
			window.removeEventListener("resize", onResize);
			document.removeEventListener("visibilitychange", update);
		};
	}, []);

	return (
		<div
			aria-hidden="true"
			className="new-year-confetti pointer-events-none fixed inset-0 z-40"
			data-season-decor=""
		>
			<canvas className="h-full w-full" ref={ref} />
		</div>
	);
}
