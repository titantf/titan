"use client";

import { FORUM_SEARCH_SORTS } from "@hype/contracts/forum";
import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { OptionSelect } from "@hype/ui/components/option-select";
import { SearchIcon } from "lucide-react";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useState } from "react";

import {
	SEARCH_DATE_LABELS,
	SEARCH_DATES,
	SEARCH_SORT_LABELS,
	type SearchFilters,
	searchHref,
} from "./search-options";
import { type Category, SEARCH_MIN_LENGTH } from "./types";

const ALL = "all";

const SORT_OPTIONS = FORUM_SEARCH_SORTS.map((value) => ({
	label: SEARCH_SORT_LABELS[value],
	value,
}));
const DATE_OPTIONS = SEARCH_DATES.map((value) => ({
	label: SEARCH_DATE_LABELS[value],
	value,
}));

/**
 * The Search tab's box with its category, date and order filters (#1234).
 * A filter picked after a search runs it again at once; the menus open as
 * bottom drawers on phones (OptionSelect). Those menus put text inputs of
 * their own in the form, so Enter only searches while it has a submit button.
 */
export function ForumSearch({
	initial,
	category,
	categories,
	filters,
}: {
	initial: string;
	category: string | null;
	categories: Category[];
	filters: SearchFilters;
}) {
	const router = useRouter();
	const [value, setValue] = useState(initial);
	const [scope, setScope] = useState({ category, ...filters });
	const tooShort = value.trim().length < SEARCH_MIN_LENGTH;

	const run = (next: typeof scope) => {
		if (value.trim().length < SEARCH_MIN_LENGTH) {
			return;
		}
		router.push(searchHref(value.trim(), next.category, next) as Route);
	};
	const change = (patch: Partial<typeof scope>) => {
		const next = { ...scope, ...patch };
		setScope(next);
		run(next);
	};

	return (
		<form
			className="space-y-2"
			onSubmit={(e) => {
				e.preventDefault();
				if (!tooShort) {
					run(scope);
				}
			}}
		>
			<div className="flex gap-2">
				<div className="relative min-w-0 flex-1">
					<SearchIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
					<Input
						aria-label="Search threads and replies"
						autoFocus
						className="h-10 pl-9"
						maxLength={100}
						onChange={(e) => setValue(e.target.value)}
						placeholder="Type 5 or more characters to search…"
						value={value}
					/>
				</div>
				<Button className="h-10 px-4" disabled={tooShort} type="submit">
					Search
				</Button>
			</div>
			<div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
				<div className="col-span-2 sm:col-span-1">
					<OptionSelect
						aria-label="Category"
						onValueChange={(next) =>
							change({ category: next === ALL ? null : next })
						}
						options={[
							{ label: "All categories", value: ALL },
							...categories.map((c) => ({ label: c.name, value: c.id })),
						]}
						value={scope.category ?? ALL}
					/>
				</div>
				<OptionSelect
					aria-label="Date"
					onValueChange={(date) => change({ date })}
					options={DATE_OPTIONS}
					value={scope.date}
				/>
				<OptionSelect
					aria-label="Sort by"
					onValueChange={(sort) => change({ sort })}
					options={SORT_OPTIONS}
					value={scope.sort}
				/>
			</div>
		</form>
	);
}
