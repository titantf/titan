/// <reference types="bun" />
// A settings form follows the settings that are read again while it is open,
// but never over something typed. A page that shows its last copy first would
// else save old values over what somebody else set.
import { describe, expect, test } from "bun:test";
import { useState } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { useSavedForm } from "./use-saved-form";

interface Rules {
	minimum: number;
	percent: number;
}

const OLD: Rules = { minimum: 3, percent: 50 };
const NEW: Rules = { minimum: 5, percent: 60 };

const toDraft = (rules: Rules) => ({
	minimum: String(rules.minimum),
	percent: String(rules.percent),
});

/** A form on the old rules that gets the new ones; `typed` comes first. */
function fieldsAfter(typed?: Partial<ReturnType<typeof toDraft>>) {
	const Form = () => {
		const [step, setStep] = useState(0);
		const { draft, setDraft } = useSavedForm(step < 2 ? OLD : NEW, toDraft);
		if (step === 0 && typed) {
			setDraft((now) => ({ ...now, ...typed }));
		}
		if (step < 2) {
			setStep(step + 1);
		}
		return (
			<p>
				{draft.percent} {draft.minimum}
			</p>
		);
	};
	return renderToStaticMarkup(<Form />);
}

describe("useSavedForm", () => {
	test("without typed changes the fields show the newer settings", () => {
		expect(fieldsAfter()).toBe("<p>60 5</p>");
	});

	test("typed changes stay", () => {
		expect(fieldsAfter({ percent: "75" })).toBe("<p>75 3</p>");
	});
});
