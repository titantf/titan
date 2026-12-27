/// <reference types="bun" />

// What a press on Join says, and whether the steam:// link may open: a phone
// or a tablet cannot start Team Fortress 2.
import { afterAll, afterEach, describe, expect, spyOn, test } from "bun:test";

import { toast } from "@/lib/toast";

import { announceJoin } from "./announce-join";

const WINDOWS =
	"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/143.0.0.0 Safari/537.36";
const ANDROID =
	"Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 Chrome/143.0.0.0 Mobile Safari/537.36";

const real = Object.getOwnPropertyDescriptor(globalThis, "navigator");
const info = spyOn(toast, "info").mockReturnValue("info");
const success = spyOn(toast, "success").mockReturnValue("success");

/** Presses Join on this device; says whether the link was held back. */
function press(userAgent: string) {
	Object.defineProperty(globalThis, "navigator", {
		configurable: true,
		value: { maxTouchPoints: 0, userAgent },
	});
	let held = false;
	const opens = announceJoin({
		preventDefault: () => {
			held = true;
		},
	});
	return { held, opens };
}

afterEach(() => {
	info.mockClear();
	success.mockClear();
});

afterAll(() => {
	info.mockRestore();
	success.mockRestore();
	if (real) {
		Object.defineProperty(globalThis, "navigator", real);
	} else {
		Reflect.deleteProperty(globalThis, "navigator");
	}
});

describe("a press on Join", () => {
	test("on a computer the link opens Steam", () => {
		expect(press(WINDOWS)).toEqual({ held: false, opens: true });
		expect(success).toHaveBeenCalledTimes(1);
		expect(info).not.toHaveBeenCalled();
	});

	test("on a phone nothing opens, and it says where to join", () => {
		expect(press(ANDROID)).toEqual({ held: true, opens: false });
		expect(info).toHaveBeenCalledTimes(1);
		expect(success).not.toHaveBeenCalled();
	});
});
