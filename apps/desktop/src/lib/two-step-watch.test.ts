import { afterEach, expect, test } from "bun:test";
import {
	TWO_STEP_CONFIRM_CODE,
	TWO_STEP_SETUP_CODE,
} from "@hype/contracts/two-step";
import { currentConfirm, openTwoStep } from "@hype/site/lib/two-step-confirm";

import { watchTwoStep } from "./two-step-watch";

let stop: () => void = () => undefined;
afterEach(() => stop());

// What a Rust command rejects with (src-tauri/src/error.rs).
const refused = (code: string) => ({ code, message: "No" });

test("a refused staff request opens the site's page once", async () => {
	const opened: boolean[] = [];
	let time = 0;
	stop = watchTwoStep(
		(setup) => opened.push(setup),
		() => time
	);
	expect(await openTwoStep(refused(TWO_STEP_SETUP_CODE))).toBe(false);
	expect(await openTwoStep(refused(TWO_STEP_SETUP_CODE))).toBe(false);
	expect(opened).toEqual([true]);
	expect(currentConfirm()).toBeNull();
	time = 6000;
	expect(await openTwoStep(refused(TWO_STEP_CONFIRM_CODE))).toBe(false);
	expect(opened).toEqual([true, false]);
});

test("other errors open nothing", async () => {
	const opened: boolean[] = [];
	stop = watchTwoStep((setup) => opened.push(setup));
	expect(await openTwoStep(refused("FORBIDDEN"))).toBe(false);
	expect(opened).toEqual([]);
});
