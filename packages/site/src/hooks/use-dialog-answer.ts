"use client";

import { useRef, useState } from "react";

/**
 * A dialog that sends what was typed in it stays open until the answer is
 * here: closed at once, a refused or lost request took the text with it.
 * `wait(answer, close)` runs `close` when the promise went through and keeps
 * the dialog when it failed (the request says why itself); anything that is
 * no promise closes at once. `forget` when the dialog closes: an answer that
 * comes later must not close it after it was opened again.
 */
export function useDialogAnswer() {
	const [busy, setBusy] = useState(false);
	const asked = useRef(0);
	const forget = () => {
		asked.current += 1;
		setBusy(false);
	};
	const wait = (answer: unknown, close: () => void) => {
		if (!(answer instanceof Promise)) {
			close();
			return;
		}
		asked.current += 1;
		const mine = asked.current;
		const answered = (wentThrough: boolean) => {
			if (asked.current !== mine) {
				return;
			}
			setBusy(false);
			if (wentThrough) {
				close();
			}
		};
		setBusy(true);
		answer.then(
			() => answered(true),
			() => answered(false)
		);
	};
	return { busy, forget, wait };
}
