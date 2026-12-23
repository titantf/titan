"use client";

import { Checkbox } from "@hype/ui/components/checkbox";

import {
	FLAG_ORDER,
	flagWord,
	type ROLE_FLAG,
	roleFlagState,
} from "./staff-presets";

const STATE_TITLE = {
	free: undefined,
	higher: "Needs a higher role",
	role: "Comes with the role",
} as const;

/**
 * The SourceMod flags of a grant as named checkboxes (the letter is a hint).
 * The role's own letter is always on; letters of a higher role are off.
 */
export function StaffFlagPicker({
	idPrefix,
	letters,
	onChange,
	role,
}: {
	idPrefix: string;
	letters: string;
	onChange: (letters: string) => void;
	role: keyof typeof ROLE_FLAG;
}) {
	const set = new Set(letters);
	const toggle = (letter: string, on: boolean) => {
		const next = new Set(set);
		if (on) {
			next.add(letter);
		} else {
			next.delete(letter);
		}
		onChange(FLAG_ORDER.filter((l) => next.has(l)).join(""));
	};
	return (
		<fieldset className="grid gap-0.5 rounded-xl bg-tint p-2 sm:grid-cols-2">
			<legend className="sr-only">Game server flags</legend>
			{FLAG_ORDER.map((letter) => {
				const state = roleFlagState(role, letter);
				const id = `${idPrefix}-${letter}`;
				const checked =
					state === "role" || (state === "free" && set.has(letter));
				return (
					<label
						className="flex min-h-9 cursor-pointer items-center gap-3 rounded-lg px-2 py-1.5 hover:bg-tint has-data-disabled:cursor-not-allowed has-data-disabled:opacity-60"
						htmlFor={id}
						key={letter}
						title={STATE_TITLE[state]}
					>
						<Checkbox
							checked={checked}
							disabled={state !== "free"}
							id={id}
							onCheckedChange={(next) => toggle(letter, next === true)}
						/>
						<span className="min-w-0 flex-1 truncate text-sm">
							{flagWord(letter)}
						</span>
						<kbd className="shrink-0 rounded bg-tint px-1.5 font-mono text-muted-foreground text-xs">
							{letter}
						</kbd>
					</label>
				);
			})}
		</fieldset>
	);
}
