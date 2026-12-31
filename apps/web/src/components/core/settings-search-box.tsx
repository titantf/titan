"use client";

import { Button } from "@hype/ui/components/button";
import {
	Empty,
	EmptyContent,
	EmptyDescription,
	EmptyHeader,
	EmptyMedia,
	EmptyTitle,
} from "@hype/ui/components/empty";
import {
	InputGroup,
	InputGroupAddon,
	InputGroupButton,
	InputGroupInput,
} from "@hype/ui/components/input-group";
import { Kbd } from "@hype/ui/components/kbd";
import { SearchIcon, SearchXIcon, XIcon } from "lucide-react";
import { type RefObject, useEffect } from "react";

import { isSubmitEnter } from "@/lib/keys";

/** The query in the address bar, so Back and Forward bring the results back. */
export const queryInUrl = () =>
	new URLSearchParams(window.location.search).get("q") ?? "";

export function writeQuery(query: string) {
	const url = new URL(window.location.href);
	if (query) {
		url.searchParams.set("q", query);
		url.hash = "";
	} else {
		url.searchParams.delete("q");
	}
	// Without a state of its own: with Next's one, Next does not notice the new
	// address, and pressing the open tab again left the old query in the box.
	window.history.replaceState(null, "", url);
}

const isTyping = (target: EventTarget | null) =>
	target instanceof HTMLElement &&
	(target.isContentEditable ||
		["INPUT", "SELECT", "TEXTAREA"].includes(target.tagName));

/**
 * The box over a page of settings, for players (settings-search.tsx) and
 * staff (admin/search/admin-settings-search.tsx). `/` jumps to it, Enter
 * opens the first result, Escape clears it, then leaves it.
 */
export function SettingsSearchBox({
	inputRef,
	onChange,
	onEnter,
	query,
}: {
	inputRef: RefObject<HTMLInputElement | null>;
	onChange: (query: string) => void;
	/** Opens the first result; absent when nothing matches. */
	onEnter?: () => void;
	query: string;
}) {
	useEffect(() => {
		const onKey = (event: KeyboardEvent) => {
			if (
				event.key === "/" &&
				!(event.metaKey || event.ctrlKey || event.altKey) &&
				!isTyping(event.target)
			) {
				event.preventDefault();
				inputRef.current?.focus();
				inputRef.current?.select();
			}
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [inputRef]);

	return (
		<search className="block w-full">
			<InputGroup className="h-10 sm:h-9">
				<InputGroupAddon>
					<SearchIcon aria-hidden="true" />
				</InputGroupAddon>
				<InputGroupInput
					aria-label="Search settings"
					autoComplete="off"
					enterKeyHint="search"
					onChange={(event) => onChange(event.target.value)}
					onKeyDown={(event) => {
						if (event.key === "Escape" && query) {
							event.preventDefault();
							onChange("");
						} else if (event.key === "Escape") {
							event.currentTarget.blur();
						} else if (isSubmitEnter(event) && onEnter) {
							event.preventDefault();
							onEnter();
						}
					}}
					placeholder="Search settings"
					ref={inputRef}
					value={query}
				/>
				<InputGroupAddon align="inline-end">
					{query ? (
						<InputGroupButton
							aria-label="Clear search"
							onClick={() => {
								onChange("");
								inputRef.current?.focus();
							}}
							size="icon-xs"
						>
							<XIcon />
						</InputGroupButton>
					) : (
						<Kbd className="max-md:hidden">/</Kbd>
					)}
				</InputGroupAddon>
			</InputGroup>
		</search>
	);
}

/** What stands in for the page when no setting matches. */
export function NoSettingsMatch({
	hint,
	onClear,
	query,
}: {
	hint: string;
	onClear: () => void;
	query: string;
}) {
	return (
		<Empty className="border">
			<EmptyHeader>
				<EmptyMedia variant="icon">
					<SearchXIcon />
				</EmptyMedia>
				<EmptyTitle>No settings match “{query.trim()}”</EmptyTitle>
				<EmptyDescription>{hint}</EmptyDescription>
			</EmptyHeader>
			<EmptyContent>
				<Button onClick={onClear} size="sm" variant="outline">
					Clear search
				</Button>
			</EmptyContent>
		</Empty>
	);
}
