/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import { useState } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { useRowStart } from "./use-row-start";

type Row = ReturnType<typeof useRowStart>;

/**
 * The start after each step. Before every step the first free number moves on
 * by 100, as it does when somebody buys.
 */
function startsAfter(steps: readonly ((row: Row) => void)[]): number[] {
	const starts: number[] = [];
	// Setting state while rendering renders again at once, on the server too.
	function Page() {
		const [step, setStep] = useState(0);
		const row = useRowStart(1 + step * 100);
		starts.push(row.value);
		const act = steps[step];
		if (act) {
			act(row);
			setStep(step + 1);
		}
		return null;
	}
	renderToStaticMarkup(<Page />);
	return starts;
}

const wait = () => undefined;

describe("useRowStart", () => {
	test("follows the first free number while nothing was ordered", () => {
		expect(startsAfter([wait, wait])).toEqual([1, 101, 201]);
	});

	test("an order without an answer keeps its start", () => {
		expect(startsAfter([(row) => row.keep(), wait])).toEqual([1, 1, 1]);
	});

	test("an order that is done starts at the first free number again", () => {
		expect(startsAfter([(row) => row.keep(), (row) => row.forget()])).toEqual([
			1, 1, 201,
		]);
	});

	test("a typed number counts", () => {
		expect(startsAfter([(row) => row.setText("777"), wait])).toEqual([
			1, 777, 777,
		]);
	});
});
