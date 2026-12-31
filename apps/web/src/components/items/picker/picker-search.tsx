"use client";

import { Input } from "@hype/ui/components/input";
import { keepFocusNear } from "@hype/ui/lib/focus-near";
import { SearchIcon, XIcon } from "lucide-react";

/** The search box of every item picker: it filters as you type. */
export function PickerSearch({
	label = "Search items",
	onChange,
	placeholder,
	value,
}: {
	label?: string;
	onChange: (search: string) => void;
	placeholder: string;
	value: string;
}) {
	return (
		<div className="relative min-w-0 flex-1">
			<SearchIcon
				aria-hidden="true"
				className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
			/>
			<Input
				aria-label={label}
				className="pr-8 pl-8 [&::-webkit-search-cancel-button]:hidden"
				enterKeyHint="search"
				onChange={(e) => onChange(e.target.value)}
				onKeyDown={(e) => {
					// It filters as you type; Enter must not send a form the
					// picker sits in (a trade post, a mystery box).
					if (e.key === "Enter") {
						e.preventDefault();
					}
				}}
				placeholder={placeholder}
				type="search"
				value={value}
			/>
			{value ? (
				<button
					aria-label="Clear the search"
					className="absolute top-1/2 right-1.5 flex size-6 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:bg-tint hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
					onClick={(event) => {
						keepFocusNear(event);
						onChange("");
					}}
					type="button"
				>
					<XIcon aria-hidden="true" className="size-4" />
				</button>
			) : null}
		</div>
	);
}
