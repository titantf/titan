"use client";

import { SEARCH_QUERY_MAX } from "@hype/contracts/search-words";
import { Input } from "@hype/ui/components/input";
import { Spinner } from "@hype/ui/components/spinner";
import { SearchIcon, XIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { useListUrl } from "./list-url";

/** Wait after the last key before the list reloads. */
const TYPING_PAUSE_MS = 300;

/** Right end of the box: a spinner while the list reloads, else × to clear. */
function SearchStatus({
	pending,
	value,
	onClear,
}: {
	pending: boolean;
	value: string;
	onClear: () => void;
}) {
	if (pending) {
		return <Spinner aria-label="Searching" className="size-4" />;
	}
	if (!value) {
		return null;
	}
	return (
		<button
			aria-label="Clear search"
			className="flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
			onClick={onClear}
			type="button"
		>
			<XIcon className="size-4" />
		</button>
	);
}

/**
 * Search box for a list page. Results follow the typing (after a short
 * pause), the words live in the URL (`?q=`, so a search can be shared and Back
 * works), Escape or the × clears it, and a page number resets to the first
 * page. Without JavaScript it is a plain GET form.
 */
export function ListSearch({
	label,
	placeholder,
	param = "q",
	hidden,
	className,
}: {
	/**
	 * Params the plain GET form (no JavaScript) must keep, e.g. a tab
	 * (`{ tab: "couples" }`); with JavaScript every other param is kept.
	 */
	hidden?: Readonly<Record<string, string>>;
	/** Screen reader name, e.g. "Search patch notes". */
	label: string;
	placeholder: string;
	param?: string;
	className?: string;
}) {
	const { params, pathname, pending, update } = useListUrl();
	const current = params.get(param) ?? "";
	const [value, setValue] = useState(current);
	const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

	// Back/forward or a link to another search: show what the URL says.
	useEffect(() => {
		setValue(current);
	}, [current]);

	useEffect(
		() => () => {
			if (timer.current) {
				clearTimeout(timer.current);
			}
		},
		[]
	);

	const go = (next: string) => update({ [param]: next.trim() || null });

	const change = (next: string) => {
		setValue(next);
		if (timer.current) {
			clearTimeout(timer.current);
		}
		timer.current = setTimeout(() => go(next), TYPING_PAUSE_MS);
	};

	const clear = () => {
		if (timer.current) {
			clearTimeout(timer.current);
		}
		setValue("");
		go("");
	};

	return (
		<form
			action={pathname}
			className={className}
			method="get"
			onSubmit={(e) => {
				e.preventDefault();
				if (timer.current) {
					clearTimeout(timer.current);
				}
				go(value);
			}}
		>
			{Object.entries(hidden ?? {}).map(([name, v]) => (
				<input key={name} name={name} type="hidden" value={v} />
			))}
			<div className="relative">
				<SearchIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
				<Input
					aria-label={label}
					autoComplete="off"
					className="pr-9 pl-9 [&::-webkit-search-cancel-button]:hidden"
					enterKeyHint="search"
					maxLength={SEARCH_QUERY_MAX}
					name={param}
					onChange={(e) => change(e.target.value)}
					onKeyDown={(e) => {
						if (e.key === "Escape" && value) {
							e.preventDefault();
							clear();
						}
					}}
					placeholder={placeholder}
					type="search"
					value={value}
				/>
				<span className="absolute top-1/2 right-2 flex -translate-y-1/2 items-center">
					<SearchStatus onClear={clear} pending={pending} value={value} />
				</span>
			</div>
		</form>
	);
}
