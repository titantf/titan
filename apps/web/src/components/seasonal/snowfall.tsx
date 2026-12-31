"use client";

import { useEffect, useRef } from "react";

import { SNOW } from "@/lib/seasonal-theme";

/**
 * Milliseconds between two pictures: 30 a second (#1819). The canvas covers the
 * whole page, so every picture makes the browser draw the page again.
 */
const FRAME_MS = 1000 / 30;

interface Flake {
	alpha: number;
	/** Wobble phase and rate, so flakes sway a little as they fall. */
	phase: number;
	radius: number;
	speed: number;
	sway: number;
	wind: number;
	x: number;
	y: number;
}

const between = ([min, max]: readonly [number, number]) =>
	min + Math.random() * (max - min);

function makeFlake(width: number, height: number, anywhere: boolean): Flake {
	const radius = between(SNOW.radius);
	// Bigger flakes are nearer: a bit faster and more opaque.
	const depth =
		(radius - SNOW.radius[0]) / (SNOW.radius[1] - SNOW.radius[0] || 1);
	return {
		alpha: 0.45 + depth * 0.5,
		phase: Math.random() * Math.PI * 2,
		radius,
		speed: between(SNOW.speed) * (0.7 + depth * 0.6),
		sway: 0.01 + Math.random() * 0.02,
		wind: between(SNOW.wind),
		x: Math.random() * width,
		y: anywhere ? Math.random() * height : -radius * 2,
	};
}

/**
 * Falling snow on one fixed, full-screen canvas (portfolio-dex used
 * react-snowfall; this is the same idea without the dependency). It never
 * takes pointer events, sits under menus, dialogs and toasts (z-50 and up)
 * and stops drawing while the tab is hidden, and while a game that draws its
 * own snow is on (`data-game-on` on <html>). The colour is the
 * `--season-snow` token.
 */
export function Snowfall() {
	const ref = useRef<HTMLCanvasElement>(null);

	useEffect(() => {
		const canvas = ref.current;
		const ctx = canvas?.getContext("2d");
		if (!(canvas && ctx)) {
			return;
		}
		let width = 0;
		let height = 0;
		let flakes: Flake[] = [];
		let frame = 0;
		let last = 0;
		let color = "#fff";
		let glint = color;

		const readColor = () => {
			const style = getComputedStyle(document.documentElement);
			color = style.getPropertyValue("--season-snow").trim() || "#fff";
			// At New Year every third flake is gold (new-year/new-year.css).
			glint = style.getPropertyValue("--season-snow-glint").trim() || color;
		};

		// One canvas pixel per CSS pixel: flakes are soft dots, and a sharp screen
		// would need four times the memory for them.
		const resize = () => {
			const before = { height, width };
			width = window.innerWidth;
			height = window.innerHeight;
			canvas.width = width;
			canvas.height = height;
			const count =
				width < SNOW.phoneWidth ? SNOW.phoneFlakes : SNOW.desktopFlakes;
			// Spread over the new size. A page opened in the background can start
			// at 0 by 0: its flakes would all fall from the top left corner.
			if (before.width > 0 && before.height > 0) {
				for (const flake of flakes) {
					flake.x *= width / before.width;
					flake.y *= height / before.height;
				}
			} else {
				flakes = [];
			}
			if (flakes.length > count) {
				flakes = flakes.slice(0, count);
			}
			while (flakes.length < count) {
				flakes.push(makeFlake(width, height, true));
			}
		};

		const draw = (time: number) => {
			// Frame-rate independent: 1 = one 60 fps frame. Capped after a stall.
			const dt = Math.min(3, (time - last) / (1000 / 60));
			last = time;
			ctx.clearRect(0, 0, width, height);
			for (let i = 0; i < flakes.length; i += 1) {
				const flake = flakes[i] as Flake;
				flake.phase += flake.sway * dt;
				flake.y += flake.speed * dt;
				flake.x += (flake.wind + Math.sin(flake.phase) * 0.35) * dt;
				if (flake.y - flake.radius > height) {
					flakes[i] = makeFlake(width, height, false);
					continue;
				}
				if (flake.x > width + flake.radius) {
					flake.x = -flake.radius;
				} else if (flake.x < -flake.radius) {
					flake.x = width + flake.radius;
				}
				ctx.globalAlpha = flake.alpha;
				ctx.fillStyle = i % 3 === 0 ? glint : color;
				ctx.beginPath();
				ctx.arc(flake.x, flake.y, flake.radius, 0, Math.PI * 2);
				ctx.fill();
			}
			ctx.globalAlpha = 1;
		};
		const tick = (time: number) => {
			frame = requestAnimationFrame(tick);
			// A few ms early is on time: screens do not tick at exactly 30 or 60.
			if (time - last >= FRAME_MS - 4) {
				draw(time);
			}
		};

		const start = () => {
			if (frame === 0) {
				last = performance.now();
				frame = requestAnimationFrame(tick);
			}
		};
		const stop = () => {
			cancelAnimationFrame(frame);
			frame = 0;
		};
		const root = document.documentElement;
		const update = () => {
			if (root.hasAttribute("data-game-on")) {
				stop();
				ctx.clearRect(0, 0, width, height);
			} else if (document.hidden) {
				stop();
			} else {
				start();
			}
		};

		// The token changes with light and dark.
		const themeObserver = new MutationObserver(readColor);
		themeObserver.observe(root, {
			attributeFilter: ["class", "data-new-year", "data-season"],
			attributes: true,
		});
		const gameObserver = new MutationObserver(update);
		gameObserver.observe(root, { attributeFilter: ["data-game-on"] });

		readColor();
		resize();
		update();
		window.addEventListener("resize", resize);
		document.addEventListener("visibilitychange", update);
		return () => {
			stop();
			themeObserver.disconnect();
			gameObserver.disconnect();
			window.removeEventListener("resize", resize);
			document.removeEventListener("visibilitychange", update);
		};
	}, []);

	return (
		<div aria-hidden="true" className="pointer-events-none fixed inset-0 z-40">
			<canvas
				className="h-full w-full"
				data-season-decor=""
				data-snowfall=""
				ref={ref}
			/>
		</div>
	);
}
