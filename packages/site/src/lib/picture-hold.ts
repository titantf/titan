/**
 * Keeps a form from going out while a picture for it is still being uploaded:
 * a ticket, a reply or a profile would be saved without that picture, and
 * nothing would say so.
 */
import { toast } from "./toast";

const HOLD_TOAST_ID = "picture-hold";

const sayWait = () =>
	toast.info("Your picture is still uploading. Send it again in a moment.", {
		id: HOLD_TOAST_ID,
	});

/** How many pictures are on their way, for each form or box that waits. */
const waiting = new Map<EventTarget, number>();

/**
 * What a picture put in at `element` is for: its form, or the box of an editor
 * that has none and sends from its buttons. Such a box has `data-picture-box`,
 * and its buttons send through `sendWithPictures`.
 */
export function pictureBox(
	element: Element | null | undefined
): HTMLElement | null {
	return element?.closest<HTMLElement>("form, [data-picture-box]") ?? null;
}

/** Runs `send`, or says to wait while a picture for `box` is on its way. */
export function sendWithPictures(
	box: EventTarget | null,
	send: () => void,
	onHeld: () => void = sayWait
): void {
	if (box && waiting.has(box)) {
		onHeld();
	} else {
		send();
	}
}

/**
 * Stops every try to send `form` until the answer is called. It listens on
 * the window, before the form's own handler sees the try, so a form needs no
 * code of its own. A box without a form asks `sendWithPictures`. `form` null:
 * the picture is in neither.
 */
export function holdForm(
	form: EventTarget | null | undefined,
	onHeld: () => void = sayWait,
	page?: EventTarget
): () => void {
	if (!form) {
		return () => undefined;
	}
	const target = page ?? window;
	const stop = (event: Event) => {
		if (event.target === form) {
			event.preventDefault();
			event.stopImmediatePropagation();
			onHeld();
		}
	};
	target.addEventListener("submit", stop, true);
	waiting.set(form, (waiting.get(form) ?? 0) + 1);
	let on = true;
	return () => {
		if (!on) {
			return;
		}
		on = false;
		target.removeEventListener("submit", stop, true);
		const left = (waiting.get(form) ?? 1) - 1;
		if (left > 0) {
			waiting.set(form, left);
		} else {
			waiting.delete(form);
		}
	};
}
