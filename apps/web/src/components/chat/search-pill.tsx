"use client";

import {
	InputGroup,
	InputGroupAddon,
	InputGroupInput,
} from "@hype/ui/components/input-group";
import { cn } from "@hype/ui/lib/utils";
import { SearchIcon } from "lucide-react";

/** X's round search field: a filled pill with the glass on the left. */
export function SearchPill({
	value,
	onChange,
	label,
	className,
}: {
	value: string;
	onChange: (value: string) => void;
	/** Accessible name and placeholder, e.g. "Search servers". */
	label: string;
	className?: string;
}) {
	return (
		<InputGroup className={cn("h-10 rounded-full", className)}>
			<InputGroupAddon className="pl-3.5">
				<SearchIcon aria-hidden="true" />
			</InputGroupAddon>
			<InputGroupInput
				aria-label={label}
				// 16 px on phones: smaller text makes iOS zoom in on focus.
				className="text-base md:text-[15px]"
				onChange={(e) => onChange(e.target.value)}
				placeholder={label}
				type="search"
				value={value}
			/>
		</InputGroup>
	);
}
