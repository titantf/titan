"use client";

import { CommandItem } from "@hype/ui/components/command";
import { RotateCwIcon } from "lucide-react";

import { missedText } from "@/components/core/search-status";

const NOTE = "px-3 py-2 text-muted-foreground text-sm";

/** Under the results of the search menu: more may come, or a part is missing. */
export function SearchNote({
	failed,
	missed,
	searching,
}: {
	failed: boolean;
	/** The parts that could not be searched. */
	missed: readonly string[];
	searching: boolean;
}) {
	if (searching) {
		return <p className={NOTE}>Searching…</p>;
	}
	if (failed) {
		return <p className={NOTE}>The search is not answering right now.</p>;
	}
	return missed.length > 0 ? (
		<p className={NOTE}>{missedText(missed)}</p>
	) : null;
}

/** The row that asks again what did not answer (#5825). */
export function SearchAgainItem({
	disabled,
	onSelect,
	value,
}: {
	disabled: boolean;
	onSelect: () => void;
	value: string;
}) {
	return (
		<CommandItem
			disabled={disabled}
			forceMount
			onSelect={onSelect}
			value={value}
		>
			<RotateCwIcon />
			Try again
		</CommandItem>
	);
}
