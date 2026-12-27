"use client";

import { Input } from "@hype/ui/components/input";
import { Spinner } from "@hype/ui/components/spinner";
import { cn } from "@hype/ui/lib/utils";
import { SearchIcon, XIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { isSubmitEnter } from "@/lib/keys";

/** Wait after the last key before the list asks again. */
const TYPING_PAUSE_MS = 300;

/**
 * Right end of the box: a spinner while the list reloads, else × to clear.
 * The spinner is the braille one (#101): it sits in a line of text.
 */
function SearchStatus({
	onClear,
	pending,
	value,
}: {
	onClear: () => void;
	pending: boolean;
	value: string;
}) {
	if (pending) {
		return (
			<Spinner
				aria-label="Searching"
				className="size-6 text-muted-foreground"
				variant="braille"
			/>
		);
	}
	if (!value) {
		return null;
	}
	return (
		<button
			aria-label="Clear search"
			className="flex size-6 items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-tint-strong hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
			onClick={onClear}
			type="button"
		>
			<XIcon aria-hidden="true" className="size-4" />
		</button>
	);
}

/**
 * The search box above a list on a player page: a magnifier, the words and ×
 * to clear. Escape clears it too. It holds no state: a list that filters in
 * the page keeps the text itself, one that asks the server or changes the
 * address uses `useTypedSearch`.
 */
export function SearchField({
	className,
	label,
	maxLength,
	name,
	onChange,
	onClear = () => onChange(""),
	onEnter,
	pending = false,
	placeholder,
	value,
}: {
	/** The place and width of the box. */
	className?: string;
	/** Screen reader name, e.g. "Search servers". */
	label: string;
	maxLength?: number;
	/** For a form that works without JavaScript. */
	name?: string;
	onChange: (value: string) => void;
	/** × and Escape; the same as an empty text when left out. */
	onClear?: () => void;
	/** Enter: search now, without the pause. */
	onEnter?: () => void;
	/** The list is on its way: a spinner in the place of ×. */
	pending?: boolean;
	placeholder: string;
	value: string;
}) {
	const input = useRef<HTMLInputElement>(null);
	return (
		<div className={cn("relative", className)}>
			<SearchIcon
				aria-hidden="true"
				className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
			/>
			<Input
				aria-label={label}
				autoComplete="off"
				className="pr-9 pl-9 [&::-webkit-search-cancel-button]:hidden"
				enterKeyHint="search"
				maxLength={maxLength}
				name={name}
				onChange={(event) => onChange(event.target.value)}
				onKeyDown={(event) => {
					if (event.key === "Escape" && value) {
						event.preventDefault();
						onClear();
					} else if (isSubmitEnter(event)) {
						onEnter?.();
					}
				}}
				placeholder={placeholder}
				ref={input}
				spellCheck={false}
				type="search"
				value={value}
			/>
			<span className="absolute top-1/2 right-2 flex -translate-y-1/2 items-center">
				<SearchStatus
					onClear={() => {
						onClear();
						// × goes away with the text: the keyboard stays in the box.
						input.current?.focus();
					}}
					pending={pending}
					value={value}
				/>
			</span>
		</div>
	);
}

/**
 * The text of a `SearchField` whose list follows the typing after a short
 * pause: spread the result on the field. `current` is the search the list
 * shows now. What the box sent itself never writes over newer typing; a
 * change from outside (Back, "Clear filters") fills the box.
 */
export function useTypedSearch(
	current: string,
	onSearch: (text: string) => void
) {
	const [value, setValue] = useState(current);
	const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
	const sent = useRef(current.trim());
	const latest = useRef(onSearch);
	latest.current = onSearch;

	useEffect(() => {
		const next = current.trim();
		if (next !== sent.current) {
			clearTimeout(timer.current);
			sent.current = next;
			setValue(current);
		}
	}, [current]);

	useEffect(() => () => clearTimeout(timer.current), []);

	const send = (text: string) => {
		clearTimeout(timer.current);
		const next = text.trim();
		if (next !== sent.current) {
			sent.current = next;
			latest.current(next);
		}
	};

	return {
		onChange: (text: string) => {
			setValue(text);
			clearTimeout(timer.current);
			timer.current = setTimeout(() => send(text), TYPING_PAUSE_MS);
		},
		onClear: () => {
			setValue("");
			send("");
		},
		onEnter: () => send(value),
		value,
	};
}
