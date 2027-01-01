import { beforeEach, expect, test } from "bun:test";

import {
	forgetPageMemory,
	keepInMemory,
	memoryChanged,
	onMemoryChange,
	pageMemory,
	startPageMemory,
} from "./page-memory";

let typed: string | null = null;
const keepTyped = (name = "typed") =>
	keepInMemory<string>(
		name,
		() => typed,
		(saved) => {
			typed = saved;
		}
	);

beforeEach(() => {
	typed = null;
	forgetPageMemory();
	keepTyped();
});

test("typed text goes to the next window", () => {
	expect(pageMemory()).toBeNull();
	typed = "half a message";
	const saved = pageMemory();
	typed = null;
	startPageMemory(saved ?? "");
	expect(typed as string | null).toBe("half a message");
	typed = null;
	expect(pageMemory()).toBeNull();
});

test("a part that loads later gets its text then, and it is not lost before", () => {
	startPageMemory('{"late":"hi"}');
	expect(typed).toBeNull();
	expect(pageMemory()).toBe('{"late":"hi"}');
	keepInMemory<string>(
		"late",
		() => null,
		(saved) => {
			typed = saved;
		}
	);
	expect(typed as string | null).toBe("hi");
});

test("another account gets nothing that still waits", () => {
	startPageMemory('{"later":"secret"}');
	forgetPageMemory();
	expect(pageMemory()).toBeNull();
});

test("no text, broken text or far too much of it", () => {
	for (const text of ["", "null", "{", "3"]) {
		startPageMemory(text);
		expect(pageMemory()).toBeNull();
	}
	typed = "a".repeat(200_001);
	expect(pageMemory()).toBeNull();
});

test("a change is passed on", () => {
	let saves = 0;
	onMemoryChange(() => {
		saves += 1;
	});
	memoryChanged();
	expect(saves).toBe(1);
});
