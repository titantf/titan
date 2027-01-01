/// <reference types="bun" />

// Every board takes keys and clicks for a play that is already paid, so a
// press that was not meant as a move must not become one (#6528).

import { describe, expect, test } from "bun:test";
import type { GameMove } from "@hype/contracts/daily-games/types";
import { Children, isValidElement, type ReactNode } from "react";

import { LockerMatchBoard } from "./locker-match-board";
import { PayloadPushBoard } from "./payload-push-board";
import { firstClick } from "./press";
import { SupplyDropBoard } from "./supply-drop-board";

interface Props {
	children?: ReactNode;
	onKeyDown?: (event: unknown) => void;
}

/** The key handler of a board: on the board itself or on the part inside. */
function keysOf(node: ReactNode): Props["onKeyDown"] {
	for (const child of Children.toArray(node)) {
		if (!isValidElement<Props>(child)) {
			continue;
		}
		const found = child.props.onKeyDown ?? keysOf(child.props.children);
		if (found) {
			return found;
		}
	}
	return undefined;
}

type Draw = (onMove: (move: GameMove) => void) => ReactNode;

/** Presses one key on a fresh board: the moves it made, and who kept the key. */
function press(draw: Draw, key: string, held: Partial<KeyboardEvent> = {}) {
	const moves: GameMove[] = [];
	let kept = false;
	keysOf(draw((move) => moves.push(move)))?.({
		altKey: false,
		ctrlKey: false,
		key,
		metaKey: false,
		preventDefault: () => {
			kept = true;
		},
		repeat: false,
		target: { closest: () => ({ dataset: { locker: "1" } }) },
		...held,
	});
	return { kept, moves };
}

const crates: Draw = (onMove) =>
	SupplyDropBoard({
		board: { crates: [null, null, null], picked: null },
		locked: false,
		onMove,
	});
const track: Draw = (onMove) =>
	PayloadPushBoard({
		board: { checkpoints: 5, position: 0, signs: [4], stopped: false },
		locked: false,
		onMove,
	});
const lockers: Draw = (onMove) =>
	LockerMatchBoard({
		board: {
			lockers: new Array(8).fill(null),
			matched: new Array(8).fill(false),
			miss: null,
			open: null,
			pairs: 0,
			triesLeft: 7,
		},
		locked: false,
		onMove,
	});

describe("the keys of a board", () => {
	test("make the move they stand for", () => {
		expect(press(crates, "2").moves).toEqual([{ crate: 1 }]);
		expect(press(track, "ArrowUp").moves).toEqual([{ guess: "higher" }]);
		expect(press(track, "ArrowDown").moves).toEqual([{ guess: "lower" }]);
		expect(press(lockers, "8").moves).toEqual([{ locker: 7 }]);
	});

	test("a browser shortcut is not a move and stays the browser's", () => {
		const nothing = { kept: false, moves: [] };
		for (const held of [{ ctrlKey: true }, { metaKey: true }]) {
			expect(press(crates, "1", held)).toEqual(nothing);
			expect(press(lockers, "1", held)).toEqual(nothing);
			expect(press(track, "ArrowUp", held)).toEqual(nothing);
		}
		expect(press(lockers, "ArrowLeft", { altKey: true })).toEqual(nothing);
	});

	test("a key that is held down does not make the next move too", () => {
		const held = { repeat: true };
		expect(press(track, "ArrowUp", held)).toEqual({ kept: true, moves: [] });
		expect(press(track, "Enter", held).kept).toBe(true);
		expect(press(track, "Enter").kept).toBe(false);
		expect(press(lockers, "1", held).moves).toEqual([]);
		expect(press(lockers, "Enter", held).kept).toBe(true);
	});
});

test("the second click of a double click makes no move", () => {
	let moves = 0;
	const click = firstClick(() => {
		moves += 1;
	});
	click({ detail: 1 });
	click({ detail: 2 });
	expect(moves).toBe(1);
	// Enter and Space on a button arrive as a click with detail 0.
	click({ detail: 0 });
	expect(moves).toBe(2);
});
