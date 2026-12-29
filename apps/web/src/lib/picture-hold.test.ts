/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import { holdForm } from "@/lib/picture-hold";

/** One target plays the form and the page around it. */
function setUp() {
	const form = new EventTarget();
	const seen = { held: 0, sent: 0 };
	const send = () => {
		const event = new Event("submit", { cancelable: true });
		form.dispatchEvent(event);
		return event.defaultPrevented;
	};
	const onHeld = () => {
		seen.held += 1;
	};
	const onSubmit = () => {
		seen.sent += 1;
	};
	return { form, onHeld, onSubmit, seen, send };
}

describe("a form with a picture on its way", () => {
	test("is not sent, and the player is told; after that it is", () => {
		const { form, onHeld, onSubmit, seen, send } = setUp();
		const release = holdForm(form, onHeld, form);
		form.addEventListener("submit", onSubmit);
		expect(send()).toBe(true);
		expect(seen).toEqual({ held: 1, sent: 0 });
		release();
		expect(send()).toBe(false);
		expect(seen).toEqual({ held: 1, sent: 1 });
	});

	test("waits for each of two pictures, and says it once a try", () => {
		const { form, onHeld, onSubmit, seen, send } = setUp();
		const first = holdForm(form, onHeld, form);
		const second = holdForm(form, onHeld, form);
		form.addEventListener("submit", onSubmit);
		send();
		first();
		send();
		expect(seen).toEqual({ held: 2, sent: 0 });
		second();
		send();
		expect(seen).toEqual({ held: 2, sent: 1 });
	});

	test("another form goes out, and so does one without a hold", () => {
		const { form, onHeld, onSubmit, seen, send } = setUp();
		holdForm(new EventTarget(), onHeld, form);
		holdForm(null, onHeld, form);
		form.addEventListener("submit", onSubmit);
		expect(send()).toBe(false);
		expect(seen).toEqual({ held: 0, sent: 1 });
	});
});
