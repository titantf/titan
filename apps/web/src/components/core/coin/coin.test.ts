/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { coinPose, TURN_SECONDS } from "./coin-runtime";

const WEB = join(import.meta.dir, "../../../..");

const BITS_14 = 16_384;

/** Width and height of a WebP (VP8X, VP8L or VP8 chunk). */
function webpSize(file: string): { height: number; width: number } {
	const b = readFileSync(join(WEB, "public/art/currency", file));
	expect(b.toString("ascii", 0, 4)).toBe("RIFF");
	expect(b.toString("ascii", 8, 12)).toBe("WEBP");
	const chunk = b.toString("ascii", 12, 16);
	if (chunk === "VP8X") {
		return {
			height: 1 + b.readUIntLE(27, 3),
			width: 1 + b.readUIntLE(24, 3),
		};
	}
	if (chunk === "VP8L") {
		const bits = b.readUInt32LE(21);
		return {
			height: 1 + (Math.floor(bits / BITS_14) % BITS_14),
			width: 1 + (bits % BITS_14),
		};
	}
	return {
		height: b.readUInt16LE(28) % BITS_14,
		width: b.readUInt16LE(26) % BITS_14,
	};
}

const KINDS = ["credits", "luckycoins", "gems"] as const;
/** The spin starts on the first frame... */
const FIRST_FRAME = /0%\s*\{\s*background-position: 0% 0;/;
/** ...and holds no frame across two stops (a rest, like "0%, 72%"). */
const HELD_STOP = /\d+%,\s*\d+%/;

describe("3D coin", () => {
	test("all coins turn together, one full turn per TURN_SECONDS", () => {
		const a = coinPose(1000);
		const b = coinPose(1000 + TURN_SECONDS * 1000);
		expect(b.turn).toBeCloseTo(a.turn, 6);
		const half = coinPose(1000 + (TURN_SECONDS * 1000) / 2);
		const turned =
			(((half.turn - a.turn) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
		expect(turned).toBeCloseTo(Math.PI, 6);
	});

	test("the turn never rests: it moves between any two frames", () => {
		const step = 1000 / 30;
		for (let i = 0; i < 300; i += 1) {
			const a = coinPose(i * step).turn;
			const b = coinPose((i + 1) * step).turn;
			expect(b).not.toBeCloseTo(a, 6);
		}
	});

	test("the light sweep is off between sweeps and 0..1 during one", () => {
		const sweeps = Array.from(
			{ length: 200 },
			(_, i) => coinPose(i * 50).sweep
		);
		expect(sweeps.some((s) => s === -1)).toBe(true);
		const lit = sweeps.filter((s) => s !== -1);
		expect(lit.length).toBeGreaterThan(0);
		expect(lit.every((s) => s >= 0 && s <= 1)).toBe(true);
	});

	test.each(KINDS)("the %s stills are square", (kind) => {
		expect(webpSize(`${kind}.webp`)).toEqual({ height: 512, width: 512 });
		expect(webpSize(`${kind}-96.webp`)).toEqual({ height: 96, width: 96 });
	});

	test.each(KINDS)(
		"coin.css steps through every frame of the %s spin sprite",
		(kind) => {
			const { height, width } = webpSize(`${kind}-spin-64.webp`);
			const frames = width / height;
			expect(Number.isInteger(frames)).toBe(true);
			const css = readFileSync(join(WEB, "src/coin.css"), "utf8");
			expect(css).toContain(`background-size: ${frames * 100}% 100%`);
			expect(css).toContain(`steps(${frames}, jump-none)`);
			expect(css).toContain(`/art/currency/${kind}-spin-64.webp`);
		}
	);

	test("coin.css spins without a rest, and not with reduced motion", () => {
		const css = readFileSync(join(WEB, "src/coin.css"), "utf8");
		const keyframes = css.slice(css.indexOf("@keyframes coin-spin"));
		expect(keyframes).toMatch(FIRST_FRAME);
		expect(keyframes).not.toMatch(HELD_STOP);
		expect(css).toContain("prefers-reduced-motion");
		expect(css).toContain("[data-quiet] .coin-spin");
	});
});
