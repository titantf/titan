/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import { holdForm, sendWithPictures } from "@/lib/picture-hold";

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

describe("an editor without a form", () => {
	test("sends nothing until each of its pictures is in", () => {
		const { form: box, onHeld, onSubmit, seen } = setUp();
		const first = holdForm(box, onHeld, box);
		const second = holdForm(box, onHeld, box);
		const send = () => sendWithPictures(box, onSubmit, onHeld);
		send();
		first();
		// Said twice, it does not let go of the other picture.
		first();
		send();
		expect(seen).toEqual({ held: 2, sent: 0 });
		second();
		send();
		expect(seen).toEqual({ held: 2, sent: 1 });
	});

	test("does not wait for a picture of another box", () => {
		const { form: box, onHeld, onSubmit, seen } = setUp();
		const other = new EventTarget();
		const release = holdForm(other, onHeld, other);
		sendWithPictures(box, onSubmit, onHeld);
		sendWithPictures(null, onSubmit, onHeld);
		release();
		expect(seen).toEqual({ held: 0, sent: 2 });
	});
});
