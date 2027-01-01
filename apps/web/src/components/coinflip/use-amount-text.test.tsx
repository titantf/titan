/// <reference types="bun" />

import { expect, test } from "bun:test";
import { useState } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { useAmountText } from "./use-amount-text";

test("the amount is gone once the window closed, however it was closed", () => {
	const seen: string[] = [];
	// Typed while open, closed by the page after the bet, opened again.
	const opens = [true, true, false, true];
	// Setting state while rendering renders again at once, on the server too.
	function Page() {
		const [step, setStep] = useState(0);
		const [text, setText] = useAmountText(opens[step] ?? true);
		seen.push(`${step}:${text}`);
		if (step === 0) {
			setText("500");
		}
		if (step < opens.length - 1) {
			setStep(step + 1);
		}
		return null;
	}
	renderToStaticMarkup(<Page />);
	expect(seen).toContain("1:500");
	expect(seen.at(-1)).toBe("3:");
});
