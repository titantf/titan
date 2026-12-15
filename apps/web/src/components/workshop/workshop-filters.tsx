"use client";

import { Badge } from "@hype/ui/components/badge";
import { Button } from "@hype/ui/components/button";
import { Checkbox } from "@hype/ui/components/checkbox";
import { Input } from "@hype/ui/components/input";
import { Label } from "@hype/ui/components/label";
import { NativeSelect } from "@hype/ui/components/native-select";
import { SearchIcon, XIcon } from "lucide-react";
import type { Route } from "next";
import { usePathname, useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { InlineSkeleton } from "@/components/site/load-more";

import { useMe } from "@/hooks/use-me";

import {
	SORT_OPTIONS,
	STATUS_OPTIONS,
	WORKSHOP_TYPES,
	type WorkshopFilters,
} from "./types";

type ListKey = "types" | "statuses" | "scope" | "items" | "maps";

/**
 * Filter state lives in the URL. The page passes its parsed query string
 * (`query`) instead of the components reading `useSearchParams()`: that hook
 * needs a Suspense boundary, and React reveals such a boundary late in the
 * stream, which pushed the grid down after first paint (CLS).
 */
function useUrlState(query: string) {
	const router = useRouter();
	const pathname = usePathname();
	const params = new URLSearchParams(query);
	const [pending, startTransition] = useTransition();
	const list = (key: ListKey) =>
		(params.get(key) ?? "").split(",").filter(Boolean);
	const push = (mutate: (p: URLSearchParams) => void) => {
		const next = new URLSearchParams(params.toString());
		mutate(next);
		next.delete("page");
		const qs = next.toString();
		startTransition(() => {
			router.push(`${pathname}${qs ? `?${qs}` : ""}` as Route);
		});
	};
	const toggle = (key: ListKey, value: string) =>
		push((p) => {
			const current = list(key);
			const updated = current.includes(value)
				? current.filter((v) => v !== value)
				: [...current, value];
			if (updated.length) {
				p.set(key, updated.join(","));
			} else {
				p.delete(key);
			}
		});
	return { list, params, pending, push, toggle };
}

function CheckGroup({
	title,
	listKey,
	options,
	query,
}: {
	title: string;
	listKey: ListKey;
	options: { label: string; value: string }[];
	query: string;
}) {
	const { list, toggle } = useUrlState(query);
	if (options.length === 0) {
		return null;
	}
	const active = list(listKey);
	return (
		<fieldset className="space-y-2">
			<legend className="mb-2 font-medium text-muted-foreground text-xs uppercase tracking-wide">
				{title}
			</legend>
			{options.map((o) => (
				<Label
					className="flex items-center gap-2 font-normal text-sm"
					key={o.value}
				>
					<Checkbox
						checked={active.includes(o.value)}
						onCheckedChange={() => toggle(listKey, o.value)}
					/>
					{o.label}
				</Label>
			))}
		</fieldset>
	);
}

/** Right sidebar of /workshop (legacy checkbox groups rewriting the query). */
export function WorkshopSidebar({
	filters,
	query,
}: {
	filters: WorkshopFilters;
	/** The page's current query string (without `?`). */
	query: string;
}) {
	const { data: me } = useMe();
	const toOptions = (rows: { name: string }[]) =>
		rows.map((r) => ({ label: r.name, value: r.name }));
	return (
		<div className="space-y-6">
			{me ? (
				<CheckGroup
					listKey="scope"
					options={[
						{ label: "By Me", value: "mine" },
						{ label: "By Others", value: "others" },
						{ label: "My favourites", value: "favourites" },
					]}
					query={query}
					title="Filter"
				/>
			) : null}
			<CheckGroup
				listKey="statuses"
				options={STATUS_OPTIONS}
				query={query}
				title="Status"
			/>
			<CheckGroup
				listKey="types"
				options={WORKSHOP_TYPES.map((t) => ({ label: t, value: t }))}
				query={query}
				title="Type"
			/>
			<CheckGroup
				listKey="items"
				options={toOptions(filters.item)}
				query={query}
				title="Item Types"
			/>
			<CheckGroup
				listKey="maps"
				options={toOptions(filters.map)}
				query={query}
				title="Map Types"
			/>
			<CheckGroup
				listKey="maps"
				options={toOptions(filters.mission)}
				query={query}
				title="Mission Types"
			/>
		</div>
	);
}

const LIST_KEYS: ListKey[] = ["scope", "statuses", "types", "items", "maps"];
const LABELS: Record<string, string> = {
	favourites: "My favourites",
	mine: "By Me",
	others: "By Others",
	...Object.fromEntries(STATUS_OPTIONS.map((s) => [s.value, s.label])),
};

/** Search box, sort select and removable active-filter pills. */
export function WorkshopToolbar({ query }: { query: string }) {
	const { list, params, pending, push, toggle } = useUrlState(query);
	const [search, setSearch] = useState(params.get("search") ?? "");
	const active = LIST_KEYS.flatMap((key) =>
		list(key).map((value) => ({ key, value }))
	);
	return (
		<div className="space-y-3">
			<div className="flex flex-wrap gap-2">
				<form
					className="flex min-w-48 flex-1 gap-2"
					onSubmit={(e) => {
						e.preventDefault();
						push((p) => {
							if (search.trim()) {
								p.set("search", search.trim());
							} else {
								p.delete("search");
							}
						});
					}}
				>
					<Input
						aria-label="Search submissions"
						maxLength={100}
						onChange={(e) => setSearch(e.target.value)}
						placeholder="Search submissions…"
						value={search}
					/>
					<Button
						aria-label="Search"
						size="icon"
						type="submit"
						variant="outline"
					>
						<SearchIcon />
					</Button>
				</form>
				<NativeSelect
					aria-label="Sort"
					className="w-40"
					onChange={(e) =>
						push((p) => {
							p.set("sort", e.target.value);
						})
					}
					value={params.get("sort") ?? "new"}
				>
					{SORT_OPTIONS.map((s) => (
						<option key={s.value} value={s.value}>
							{s.label}
						</option>
					))}
				</NativeSelect>
			</div>
			{active.length > 0 || pending ? (
				<div className="flex flex-wrap items-center gap-1">
					{active.map(({ key, value }) => (
						<Badge
							className="cursor-pointer"
							key={`${key}:${value}`}
							onClick={() => toggle(key, value)}
							variant="secondary"
						>
							{LABELS[value] ?? value}
							<XIcon />
						</Badge>
					))}
					{pending ? <InlineSkeleton label="Updating results" /> : null}
				</div>
			) : null}
		</div>
	);
}
