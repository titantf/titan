"use client";

import {
	type ChangeEvent,
	type KeyboardEvent,
	type RefObject,
	useEffect,
	useState,
} from "react";

import {
	type DateKind,
	dateProblem,
	dateText,
	readDateText,
} from "@/lib/date-text";
import { isSubmitEnter } from "@/lib/keys";

/** Text that is being typed, next to the value it stands for. */
interface Draft {
	/** The typing is done and it is no date. */
	bad: boolean;
	/** The value before this key. */
	before: string;
	text: string;
	/** The last known time of day: a new date typed over the old keeps it. */
	time?: string;
	value: string;
}

/** Whether this browser writes 1 December as 12/1. */
function writesMonthFirst(): boolean {
	const parts = new Intl.DateTimeFormat(undefined, {
		dateStyle: "short",
	}).formatToParts(0);
	const at = (type: string) => parts.findIndex((part) => part.type === type);
	return at("month") < at("day");
}

/**
 * The text box of a date field: it shows `value` as people read it, leaves the
 * text alone while someone types, and hands on each date it understands ("" in
 * between). Leaving the box or Enter takes a short form ("9" for 09:00) and
 * writes it out; text that is no date stays, with `problem` beside it, and the
 * browser does not send the form.
 */
export function useDateText({
	box,
	kind,
	max,
	min,
	onChange,
	value,
}: {
	box: RefObject<HTMLInputElement | null>;
	kind: DateKind;
	max?: string;
	min?: string;
	onChange: (value: string) => void;
	value: string;
}) {
	const [typed, setTyped] = useState<Draft | null>(null);
	// The value came from elsewhere since (a pick, a button): that one shows.
	const draft =
		typed && (value === typed.value || value === typed.before) ? typed : null;
	const unread = Boolean(draft?.text.trim()) && draft?.value === "";
	const check = { kind, max, min, value };
	const blocks = dateProblem({ ...check, bad: unread });

	// Also while typing: Enter must not send a form with half a date.
	useEffect(() => {
		box.current?.setCustomValidity(blocks);
	}, [blocks, box]);

	const finish = () => {
		if (!draft) {
			return;
		}
		const empty = draft.text.trim() === "";
		const next = empty
			? ""
			: readDateText(draft.text, kind, {
					loose: true,
					monthFirst: writesMonthFirst(),
					time: draft.time,
				});
		if (next === null) {
			setTyped({ ...draft, bad: true, before: value });
			return;
		}
		setTyped(null);
		if (next !== value) {
			onChange(next);
		}
	};

	return {
		/** A value picked from the calendar, in place of what was typed. */
		pick: (next: string) => {
			setTyped(null);
			onChange(next);
		},
		/** Shown beside the box: not while someone is typing. */
		problem:
			draft && !draft.bad
				? ""
				: dateProblem({ ...check, bad: draft?.bad ?? false }),
		props: {
			onBlur: finish,
			onChange: (event: ChangeEvent<HTMLInputElement>) => {
				const text = event.target.value;
				const next =
					readDateText(text, kind, { monthFirst: writesMonthFirst() }) ?? "";
				setTyped({
					bad: false,
					before: value,
					text,
					time: value.slice(11, 16) || draft?.time,
					value: next,
				});
				if (next !== value) {
					onChange(next);
				}
			},
			onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => {
				if (isSubmitEnter(event)) {
					finish();
				}
			},
			type: "text",
			value: draft ? draft.text : dateText(value, kind),
		},
	};
}
