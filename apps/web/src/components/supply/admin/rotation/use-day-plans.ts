"use client";

import { useState } from "react";

import { storedMeanwhile } from "@/lib/edit-conflict";

import {
	afterSave,
	type DayPlan,
	type PlanEdits,
	type PlanIds,
	planIds,
	planOf,
	unsavedDays,
} from "./rotation-format";

/**
 * The pins and skips of one day in a plan window. Each day keeps its unsaved
 * picks while another day is shown. `saved` goes to a day that still waits to
 * be saved, and calls `onDone` when there is none. `seen` is the saved plan the
 * picks started from: the server refuses a save on top of what somebody else
 * saved meanwhile (#6245). `refused` then keeps the picks, and the next save
 * knows what is stored.
 */
export function useDayPlans<Item extends { id: string }>(
	plans: readonly DayPlan<Item>[],
	initialDay: string,
	onDone: () => void
) {
	const [day, setDay] = useState(initialDay);
	const [edits, setEdits] = useState<PlanEdits<Item>>({});
	const edit = edits[day];
	const { pins, skips } = edit ?? planOf(plans, day);
	const seen = edit?.seen ?? planIds({ pins, skips });
	const unsaved = unsavedDays(edits, plans);
	return {
		change: (patch: Partial<Pick<DayPlan<Item>, "pins" | "skips">>) =>
			setEdits({ ...edits, [day]: { day, pins, seen, skips, ...patch } }),
		day,
		pins,
		refused: (error: unknown) => {
			const stored = storedMeanwhile<PlanIds>(error);
			if (stored) {
				const now = { ...seen, ...stored };
				setEdits({ ...edits, [day]: { day, pins, seen: now, skips } });
			}
		},
		saved: () => {
			const next = afterSave(edits, plans, day);
			if (next) {
				setEdits(next.edits);
				setDay(next.day);
			} else {
				onDone();
			}
		},
		seen,
		setDay,
		skips,
		unsaved,
		waiting: unsaved.filter((d) => d !== day),
	};
}
