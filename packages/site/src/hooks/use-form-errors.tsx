"use client";

import { FieldError } from "@hype/ui/components/field";
import { type FormEvent, type ReactNode, useCallback, useState } from "react";
import { withCurrency } from "@/components/core/currency-amount";

type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

const isControl = (el: Element): el is Control =>
	el instanceof HTMLInputElement ||
	el instanceof HTMLSelectElement ||
	el instanceof HTMLTextAreaElement;

/** For a fault without words of its own. */
const UNKNOWN_FAULT = "Check this field.";

const REQUIRED_MARK = /\s*\*\s*$/;

/**
 * What the reader sees of a control: itself, or the button of a picker
 * (OptionSelect keeps its value in an unseen input that names the button).
 */
const visible = (el: Control): HTMLElement =>
	(el.dataset.controlId &&
		el.ownerDocument.getElementById(el.dataset.controlId)) ||
	el;

/** The visible label of a control (for the error summary). */
function fieldName(control: Control): string {
	const el = visible(control) as Control;
	const label = el.labels?.[0]?.textContent?.replace(REQUIRED_MARK, "").trim();
	return (
		label ||
		el.getAttribute("aria-label") ||
		el.getAttribute("placeholder") ||
		el.name ||
		el.id
	);
}

/** Why a number does not fit the steps of its field. No step means 1. */
function stepMessage(step: string | undefined): string {
	if (step === "0.01") {
		return "Use at most two decimals, like 4.25.";
	}
	return !step || step === "1" ? "Enter a whole number." : UNKNOWN_FAULT;
}

/** Inline copy for a failed native constraint (one wording on every form). */
export function constraintMessage(
	validity: Pick<
		ValidityState,
		| "badInput"
		| "rangeOverflow"
		| "rangeUnderflow"
		| "stepMismatch"
		| "tooLong"
		| "tooShort"
		| "typeMismatch"
		| "valueMissing"
	>,
	el: {
		max?: string;
		maxLength?: number;
		min?: string;
		minLength?: number;
		step?: string;
		type?: string;
	}
): string {
	// "1-2" in a number field reads as an empty one: not missing, but wrong.
	if (validity.badInput && el.type === "number") {
		return "Enter a number.";
	}
	if (validity.valueMissing) {
		return "This field is required.";
	}
	if (validity.tooShort) {
		return `Use at least ${el.minLength} characters.`;
	}
	if (validity.tooLong) {
		return `Use at most ${el.maxLength} characters.`;
	}
	if (validity.typeMismatch && el.type === "url") {
		return "Enter a full URL (https://…).";
	}
	if (validity.typeMismatch && el.type === "email") {
		return "Enter a full email address (name@example.com).";
	}
	if (validity.rangeUnderflow) {
		return `Enter ${el.min} or more.`;
	}
	if (validity.rangeOverflow) {
		return `Enter ${el.max} or less.`;
	}
	if (validity.stepMismatch && el.type === "number") {
		return stepMessage(el.step);
	}
	return UNKNOWN_FAULT;
}

/**
 * The line under a control that the browser refuses. The form's own words for
 * it win: they know what the field is for, and they are translated.
 */
export const shownFault = (
	own: string | null | undefined | false,
	validity: Parameters<typeof constraintMessage>[0],
	el: Parameters<typeof constraintMessage>[1]
): string => own || constraintMessage(validity, el);

export interface FormErrors {
	/**
	 * Validate on submit: the form's native constraints (`required`,
	 * `minLength`, …, keyed by control id) plus `extra` checks for custom
	 * controls (`{ [id]: message | null }`), whose words win. Marks the failed
	 * fields, moves focus to the first one and returns whether the form is valid.
	 */
	check: (
		form: HTMLFormElement,
		extra?: Record<string, string | null | undefined | false>
	) => boolean;
	/** Drop the error of `id` (call from the control's onChange). */
	clear: (id: string) => void;
	/** The inline message under the control (FieldError, role="alert"). */
	error: (id: string) => ReactNode;
	/** `aria-invalid` + `aria-describedby` for the control with this id. */
	invalid: (id: string) => {
		"aria-describedby"?: string;
		"aria-invalid"?: true;
	};
	/** `onSubmit` wrapper: preventDefault, check, then run `submit`. */
	onSubmit: (
		submit: () => void,
		extra?: () => Record<string, string | null | undefined | false>
	) => (e: FormEvent<HTMLFormElement>) => void;
	/** Every current error as one list (long forms: next to the submit button). */
	summary: () => ReactNode;
}

/**
 * The one form-validation pattern (ux sweep): forms set `noValidate`, keep
 * the submit button enabled, and show why a submission failed inline under
 * each field (aria-invalid + aria-describedby, focus on the first invalid
 * field). Toasts are for server/network errors only.
 */
export function useFormErrors(): FormErrors {
	const [errors, setErrors] = useState<Record<string, string>>({});
	const [labels, setLabels] = useState<Record<string, string>>({});

	const check = useCallback<FormErrors["check"]>((form, extra = {}) => {
		const next: Record<string, string> = {};
		const names: Record<string, string> = {};
		let first: HTMLElement | null = null;
		for (const el of Array.from(form.elements)) {
			if (!isControl(el) || el.validity.valid) {
				continue;
			}
			// Controls the form did not wire with invalid(id) (e.g. repeated
			// rows) are still marked for assistive tech until edited.
			const shown = visible(el);
			shown.setAttribute("aria-invalid", "true");
			el.addEventListener(
				"input",
				() => shown.removeAttribute("aria-invalid"),
				{ once: true }
			);
			const key = shown.id || el.name || `field-${Object.keys(next).length}`;
			next[key] = shownFault(extra[key], el.validity, el as HTMLInputElement);
			names[key] = fieldName(el);
			first ??= shown;
		}
		for (const [id, message] of Object.entries(extra)) {
			if (message && !next[id]) {
				next[id] = message;
				const el = form.ownerDocument.getElementById(id);
				// A rich text box is no form control: its aria-label names it.
				const name =
					el && isControl(el) ? fieldName(el) : el?.getAttribute("aria-label");
				names[id] = name || id;
				first ??= el;
			}
		}
		setErrors(next);
		setLabels(names);
		// Focus the first invalid field in document order (the extra checks
		// arrive in key order, which need not match the layout).
		const inOrder = Array.from(form.querySelectorAll<HTMLElement>("[id]")).find(
			(el) => el.id in next
		);
		first = inOrder ?? first;
		first?.focus();
		return Object.keys(next).length === 0;
	}, []);

	const clear = useCallback((id: string) => {
		setErrors((prev) => {
			if (!(id in prev)) {
				return prev;
			}
			const { [id]: _, ...rest } = prev;
			return rest;
		});
	}, []);

	const error = (id: string) =>
		errors[id] ? (
			<FieldError id={`${id}-error`}>{withCurrency(errors[id])}</FieldError>
		) : null;

	const invalid = (id: string) =>
		errors[id]
			? { "aria-describedby": `${id}-error`, "aria-invalid": true as const }
			: {};

	const summary = () => {
		const entries = Object.entries(errors);
		if (entries.length === 0) {
			return null;
		}
		return (
			<FieldError>
				<ul className="ml-4 list-disc space-y-0.5">
					{entries.map(([key, message]) => (
						<li key={key}>
							{labels[key] ? `${labels[key]}: ` : ""}
							{withCurrency(message)}
						</li>
					))}
				</ul>
			</FieldError>
		);
	};

	const onSubmit: FormErrors["onSubmit"] = (submit, extra) => (e) => {
		e.preventDefault();
		if (check(e.currentTarget, extra?.())) {
			submit();
		}
	};

	return { check, clear, error, invalid, onSubmit, summary };
}
