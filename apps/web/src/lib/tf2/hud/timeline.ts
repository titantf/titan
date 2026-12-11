// Undo and redo over one value, as plain functions. A change is either a
// step of its own, or a live preview inside a gesture (a drag) that becomes
// one step when the gesture ends, so a whole drag undoes at once.

/** Steps kept to undo; older ones fall off. */
export const MAX_STEPS = 200;

export interface Timeline<T> {
	future: readonly T[];
	/** Where a running gesture started; null outside a gesture. */
	gestureStart: T | null;
	past: readonly T[];
	present: T;
}

export function startTimeline<T>(present: T): Timeline<T> {
	return { future: [], gestureStart: null, past: [], present };
}

/** One step to a new value; the same value is no step. */
export function stepTo<T>(timeline: Timeline<T>, value: T): Timeline<T> {
	if (Object.is(value, timeline.present)) {
		return timeline.gestureStart === null
			? timeline
			: { ...timeline, gestureStart: null };
	}
	return {
		future: [],
		gestureStart: null,
		past: [...timeline.past, timeline.present].slice(-MAX_STEPS),
		present: value,
	};
}

/** Shows a value during a gesture without making a step. */
export function previewTo<T>(timeline: Timeline<T>, value: T): Timeline<T> {
	return {
		...timeline,
		gestureStart: timeline.gestureStart ?? timeline.present,
		present: value,
	};
}

/** Ends a gesture: one step back to where it started, if anything changed. */
export function commitGesture<T>(timeline: Timeline<T>): Timeline<T> {
	const start = timeline.gestureStart;
	if (start === null) {
		return timeline;
	}
	if (Object.is(start, timeline.present)) {
		return { ...timeline, gestureStart: null };
	}
	return {
		future: [],
		gestureStart: null,
		past: [...timeline.past, start].slice(-MAX_STEPS),
		present: timeline.present,
	};
}

export function undoStep<T>(timeline: Timeline<T>): Timeline<T> {
	const previous = timeline.past.at(-1);
	if (previous === undefined) {
		return timeline;
	}
	return {
		future: [timeline.present, ...timeline.future],
		gestureStart: null,
		past: timeline.past.slice(0, -1),
		present: previous,
	};
}

export function redoStep<T>(timeline: Timeline<T>): Timeline<T> {
	const [next, ...rest] = timeline.future;
	if (next === undefined) {
		return timeline;
	}
	return {
		future: rest,
		gestureStart: null,
		past: [...timeline.past, timeline.present],
		present: next,
	};
}
