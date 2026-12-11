"use client";

import { useEffect, useRef } from "react";

import { SNOW } from "@/lib/seasonal-theme";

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
 * and stops drawing while the tab is hidden. The colour is the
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

		const readColor = () => {
			color =
				getComputedStyle(document.documentElement)
					.getPropertyValue("--season-snow")
					.trim() || "#fff";
		};

		const resize = () => {
			const dpr = Math.min(window.devicePixelRatio || 1, 2);
			width = window.innerWidth;
			height = window.innerHeight;
			canvas.width = Math.round(width * dpr);
			canvas.height = Math.round(height * dpr);
			ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
			const count =
				width < SNOW.phoneWidth ? SNOW.phoneFlakes : SNOW.desktopFlakes;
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
			ctx.fillStyle = color;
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
				ctx.beginPath();
				ctx.arc(flake.x, flake.y, flake.radius, 0, Math.PI * 2);
				ctx.fill();
			}
			ctx.globalAlpha = 1;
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
		const onVisibility = () => (document.hidden ? stop() : start());

		// The token changes with light and dark.
		const themeObserver = new MutationObserver(readColor);
		themeObserver.observe(document.documentElement, {
			attributeFilter: ["class", "data-season"],
			attributes: true,
		});

		readColor();
		resize();
		start();
		window.addEventListener("resize", resize);
		document.addEventListener("visibilitychange", onVisibility);
		return () => {
			stop();
			themeObserver.disconnect();
			window.removeEventListener("resize", resize);
			document.removeEventListener("visibilitychange", onVisibility);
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
