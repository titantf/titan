// The nameplates, frames and name styles players design (#1630): the numbers
// they are drawn from, and what of them moves.
import { describe, expect, test } from "bun:test";

import {
	type FlairPiece,
	FRAME_SHAPES,
	idOfPiece,
	PIECE_LIMITS,
} from "@hype/contracts/flair-piece";
import { PIECE_START } from "@hype/contracts/flair-piece-options";
import { renderToStaticMarkup } from "react-dom/server";

import { PieceArt } from "@/components/flair/piece-art";
import {
	blend,
	frameLines,
	glowOf,
	nameVars,
	paintId,
} from "@/components/flair/piece-model";
import { PieceName } from "@/components/flair/piece-name";

const { frame, nameplate, nameStyle } = PIECE_START;
const UPLOAD = "0123456789abcdef0123456789abcdef";
const SAFE_ID_RE = /^piece-[\w-]+$/;

const draw = (piece: FlairPiece): string =>
	renderToStaticMarkup(<PieceArt id={idOfPiece(piece, false)} piece={piece} />);

describe("what a design is drawn from", () => {
	test("one colour is a blend of itself", () => {
		expect(blend(90, ["#ff0000"])).toBe(
			"linear-gradient(90deg, #ff0000, #ff0000)"
		);
		expect(blend(5, ["#ff0000", "#00ff00"])).toBe(
			"linear-gradient(5deg, #ff0000, #00ff00)"
		);
	});

	test("a paint has a plain id for every frame", () => {
		for (const shape of FRAME_SHAPES) {
			expect(paintId(idOfPiece({ ...frame, shape }, true))).toMatch(SAFE_ID_RE);
		}
	});

	test("every shape has a line at every thickness; the laurel its leaves", () => {
		for (const shape of FRAME_SHAPES) {
			for (const width of PIECE_LIMITS.frameWidth) {
				const lines = frameLines({ ...frame, shape, width });
				expect(lines.length > 0).toBe(shape !== "laurel");
				expect(lines.every((line) => line.width > 0)).toBe(true);
			}
		}
	});

	test("no glow, no soft copies", () => {
		expect(glowOf(0)).toEqual([]);
		expect(glowOf(3)).toHaveLength(2);
	});

	test("a plain name has no shadow, a sweeping one ends as it starts", () => {
		const plain = { ...nameStyle, glow: 0, outline: null };
		expect(nameVars(plain, null)).toMatchObject({
			"--day-lit": "none",
			"--face": "inherit",
		});
		const sweep = nameVars(
			{ ...plain, day: ["#111111", "#222222"], move: "sweep" },
			null
		);
		expect(sweep).toMatchObject({
			"--day": "linear-gradient(90deg, #111111, #222222, #111111)",
		});
	});
});

describe("PieceArt", () => {
	test("a still design has nothing that moves", () => {
		for (const piece of [frame, nameplate]) {
			expect(draw(piece)).toContain("data-flair-art");
			expect(draw(piece)).not.toContain("flair-anim");
		}
	});

	test("a moving one can be held still like all flair", () => {
		expect(draw({ ...frame, move: "turn" })).toContain("flair-anim");
		expect(draw({ ...nameplate, motion: "snow" })).toContain("flair-anim");
	});

	test("an effect of the theme designer is drawn on a canvas", () => {
		const motion = {
			amount: 50,
			direction: 0,
			id: "embers",
			size: 100,
			speed: 100,
		};
		expect(draw({ ...nameplate, motion })).toContain("<canvas");
		expect(draw(nameplate)).not.toContain("<canvas");
	});

	test("a player's own picture takes the place of the shape", () => {
		const html = draw({ ...frame, picture: { size: 120, upload: UPLOAD } });
		expect(html).toContain(`/${UPLOAD}.webp`);
		expect(html).not.toContain("<svg");
	});

	test("a player's own picture is the small copy, not the upload (#1459)", () => {
		const copy = `/img/v1/1024/media/uploads/${UPLOAD}.webp.webp`;
		const pictures: FlairPiece[] = [
			{ ...frame, picture: { size: 120, upload: UPLOAD } },
			{ ...nameplate, picture: { upload: UPLOAD, x: 50, y: 50, zoom: 1 } },
		];
		for (const piece of pictures) {
			expect(draw(piece)).toContain(copy);
			expect(draw(piece)).not.toContain("https://media.titan.tf/uploads/");
		}
	});
});

describe("PieceName", () => {
	const name = (piece: typeof nameStyle) =>
		renderToStaticMarkup(<PieceName piece={piece}>Player</PieceName>);

	test("writes the name, and moves only when it was made to", () => {
		const still = name({ ...nameStyle, move: "none" });
		expect(still).toContain("Player");
		expect(still).not.toContain("flair-anim");
		expect(name({ ...nameStyle, move: "pulse" })).toContain("flair-anim");
	});
});
