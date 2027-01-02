import { expect, test } from "bun:test";

import { answeredAge, needsAge } from "./age";
import type { Account } from "./types";

const ME: Account = {
	age: { bracket: null },
	balances: {},
	level: 1,
	plus: false,
	unreadNotifications: 0,
	user: { id: "u1", image: null, name: "Ana", role: "user", steamId: null },
};

test("the question is gone at the answer", () => {
	expect(needsAge(ME)).toBe(true);
	const answered = answeredAge(ME, false);
	expect(needsAge(answered)).toBe(false);
	expect(answered?.user).toEqual(ME.user);
});

test("under 16 is signed out at the answer", () => {
	expect(answeredAge(ME, true)).toBeNull();
});

test("an account that is not read yet stays so", () => {
	expect(answeredAge(undefined, false)).toBeUndefined();
	expect(answeredAge(null, false)).toBeNull();
});
