// A campaign step's rules (titan#1329): the classes, maps, game modes and time
// limit it counts under, as small pills under its task and as lines in the
// step preview. The server reads them from the step's Titan Law filter.
import {
	mapKinds,
	mapsNote,
	mapWords,
	modeLabel,
} from "@hype/contracts/law-notes";
import { className } from "@hype/contracts/law-words";
import { cn } from "@hype/ui/lib/utils";
import { TimerIcon } from "lucide-react";

import { ClassIcon } from "@/components/core/class-icon";

import type { HubStepRules } from "../types";

const or = (items: string[]) => items.join(" or ");

/** 45 → "45 s", 120 → "2 min", 150 → "2 min 30 s". */
function duration(seconds: number): string {
	if (seconds < 120) {
		return `${seconds} s`;
	}
	const minutes = Math.floor(seconds / 60);
	const rest = seconds % 60;
	return rest === 0 ? `${minutes} min` : `${minutes} min ${rest} s`;
}

/** The time limit on a pill: "Within 30 s", "First 60 s of a round". */
function timeWords(limit: NonNullable<HubStepRules["timeLimit"]>): string {
	const span = duration(limit.seconds);
	return limit.fromStart ? `First ${span} of a round` : `Within ${span}`;
}

/** The rules as lines for the step preview's Rules list. */
export function stepRuleNotes(rules: HubStepRules | undefined): string[] {
	if (!rules) {
		return [];
	}
	const notes: string[] = [];
	if (rules.classes.length > 0) {
		notes.push(`Play ${or(rules.classes.map(className))}`);
	}
	if (rules.maps.length > 0) {
		notes.push(mapsNote(rules.maps.map(mapWords)));
	}
	if (rules.modes.length > 0) {
		notes.push(`Mode: ${or(rules.modes.map(modeLabel))}`);
	}
	if (rules.timeLimit) {
		notes.push(timeWords(rules.timeLimit));
	}
	return notes;
}

const PILL =
	"inline-flex max-w-full items-center gap-1 rounded-xl bg-tint px-2 py-0.5 text-muted-foreground text-xs leading-4";

/**
 * The rules as pills under the step's task: class marks (named when there
 * are one or two), each map or kind of map, each mode and the time limit.
 * Spans only, as the row is a button.
 */
export function RuleChips({ rules }: { rules: HubStepRules | undefined }) {
	if (!rules) {
		return null;
	}
	const classes = or(rules.classes.map(className));
	return (
		<span className="flex flex-wrap gap-1.5 pt-0.5">
			<span className="sr-only">Rules: </span>
			{rules.classes.length > 0 ? (
				<span className={cn(PILL, "pl-0.5")} title={classes}>
					{rules.classes.map((c) => (
						<ClassIcon key={c} tfClass={c} />
					))}
					<span className={rules.classes.length > 2 ? "sr-only" : "min-w-0"}>
						{classes}
					</span>
				</span>
			) : null}
			{mapKinds([...new Set(rules.maps.map(mapWords))]).map((label) => (
				<span className={PILL} key={`map:${label}`}>
					<span className="wrap-anywhere min-w-0">{label}</span>
				</span>
			))}
			{rules.modes.map((mode) => (
				<span className={PILL} key={`mode:${mode}`}>
					{modeLabel(mode)}
				</span>
			))}
			{rules.timeLimit ? (
				<span className={PILL}>
					<TimerIcon aria-hidden="true" className="size-3.5 shrink-0" />
					{timeWords(rules.timeLimit)}
				</span>
			) : null}
		</span>
	);
}
