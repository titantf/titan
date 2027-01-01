/// <reference types="bun" />
// The sign-in dialog stays mounted on the pages its Terms link leads to. One
// that was closed there has to open again at the next sign-in link.
import { describe, expect, test } from "bun:test";
import { useState } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { useLoginOpen } from "./sign-in-dialog";

interface Step {
	/** The player closes the dialog here. */
	closes?: boolean;
	pathname: string;
}

/** Whether the dialog shows at the last of these steps. */
function showsAfter(steps: readonly Step[]): boolean {
	let shows = false;
	// Setting state while rendering renders again at once, on the server too.
	function Page() {
		const [step, setStep] = useState(0);
		const { closes, pathname } = steps[step] ?? { pathname: "/" };
		const { isHere, open, setOpen } = useLoginOpen(pathname);
		shows = isHere && open;
		if (step < steps.length - 1) {
			if (closes) {
				setOpen(false);
			}
			setStep(step + 1);
		}
		return null;
	}
	renderToStaticMarkup(<Page />);
	return shows;
}

describe("useLoginOpen", () => {
	test("shows on /login only", () => {
		expect(showsAfter([{ pathname: "/login" }])).toBe(true);
		expect(showsAfter([{ pathname: "/login" }, { pathname: "/terms" }])).toBe(
			false
		);
	});

	test("stays closed until the browser has left /login", () => {
		expect(
			showsAfter([{ closes: true, pathname: "/login" }, { pathname: "/login" }])
		).toBe(false);
	});

	test("opens again at the next sign-in link after it was closed", () => {
		expect(
			showsAfter([
				{ pathname: "/login" },
				{ pathname: "/terms" },
				{ closes: true, pathname: "/login" },
				{ pathname: "/market" },
				{ pathname: "/login" },
			])
		).toBe(true);
	});
});
