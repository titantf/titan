/// <reference types="bun" />
import { expect, test } from "bun:test";

import { cameLate, type Late, lateProblem, takeLate } from "./late-results";

const failed = { code: "GAME_RUNNING", done: null, message: "Close TF2." };
const mod = (name: string | null): Late => ({
	ended: failed,
	id: 7,
	name,
	what: "mod",
});

test("a failure says what failed", () => {
	expect(lateProblem(mod("Quiet Menu"))).toStartWith(
		"Couldn't install Quiet Menu. "
	);
	expect(lateProblem(mod(null))).toStartWith(
		"Couldn't install a download from GameBanana. "
	);
	expect(lateProblem({ ...failed, what: "restore" })).toStartWith(
		"The restore didn't finish. "
	);
});

test("a success and a stop on purpose are no problem", () => {
	const done = { files: 1, previous: [] };
	expect(
		lateProblem({ code: null, done, message: null, what: "restore" })
	).toBeNull();
	expect(
		lateProblem({ ...failed, code: "CANCELLED", what: "backup" })
	).toBeNull();
});

test("each is told once, in order", () => {
	cameLate(mod("a"), mod("b"));
	cameLate();
	cameLate(mod("c"));
	expect(takeLate()).toEqual([mod("a"), mod("b"), mod("c")]);
	expect(takeLate()).toEqual([]);
});
