import { describe, expect, test } from "bun:test";

import { type Finger, steeringFinger, withoutFinger } from "./sleigh-finger";
import { newFlight } from "./sleigh-loop";

const flight = newFlight(1);
const finger: Finger = {
	at: 0,
	down: { x: 10, y: 10 },
	flight,
	from: { x: 0, y: 4 },
	id: 7,
	moved: false,
	x: 10,
	y: 10,
};

describe("the finger that steers the sleigh", () => {
	test("steers the run it came down in", () => {
		expect(steeringFinger(finger, flight)).toBe(finger);
		expect(steeringFinger(null, flight)).toBeNull();
	});

	test("left on the screen at the end of a run, it is not in the next one", () => {
		expect(steeringFinger(finger, newFlight(1))).toBeNull();
	});

	test("goes on steering when another finger is cancelled", () => {
		expect(withoutFinger(finger, 8)).toBe(finger);
		expect(withoutFinger(finger, 7)).toBeNull();
		expect(withoutFinger(null, 7)).toBeNull();
	});
});
