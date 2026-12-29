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

/**
 * Stops every try to send `form` until the answer is called. It listens on
 * the window, before the form's own handler sees the try, so a form needs no
 * code of its own. `form` null: the picture is not in a form.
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
	return () => target.removeEventListener("submit", stop, true);
}
