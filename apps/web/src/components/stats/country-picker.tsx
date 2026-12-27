"use client";

import { Input } from "@hype/ui/components/input";
import { PopoverSheet } from "@hype/ui/components/popover-sheet";
import { SheetBody } from "@hype/ui/components/sheet-parts";
import { cn } from "@hype/ui/lib/utils";
import { CheckIcon, ChevronDownIcon, SearchIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useMemo, useState } from "react";

import { Num } from "@/components/core/num";
import { filterChipClass } from "@/components/site/filter-chip";
import { formatNumber } from "@/lib/format";

import { boardHref, type CountryOption, filterCountries } from "./board-scope";
import { flagEmoji } from "./format";

/**
 * Country chip of the scope switch: opens a searchable list of the countries
 * that have players (flag, name, player count). Each entry is a link to that
 * country's board; Enter in the search box opens the first match.
 */
export function CountryPicker({
	basePath,
	countries,
	selected,
}: {
	basePath: string;
	countries: CountryOption[];
	/** ISO2 code of the country the board shows, if any. */
	selected: string | null;
}) {
	const router = useRouter();
	const [open, setOpen] = useState(false);
	const [query, setQuery] = useState("");
	const matches = useMemo(
		() => filterCountries(countries, query),
		[countries, query]
	);
	const current = countries.find((c) => c.code === selected);
	const hrefOf = (code: string) =>
		boardHref(basePath, { country: code }) as Route;

	const openFirst = (event: FormEvent) => {
		event.preventDefault();
		const [first] = matches;
		if (first) {
			setOpen(false);
			router.push(hrefOf(first.code), { scroll: false });
		}
	};

	const search = (
		<form className="relative" onSubmit={openFirst}>
			<SearchIcon
				aria-hidden
				className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
			/>
			<Input
				aria-label="Search countries"
				autoComplete="off"
				className="h-9 pl-8"
				onChange={(event) => setQuery(event.target.value)}
				placeholder="Search countries"
				value={query}
			/>
		</form>
	);
	const status = (
		<p aria-atomic="true" className="sr-only" role="status">
			{matches.length === 1
				? "1 country"
				: `${formatNumber(matches.length)} countries`}
		</p>
	);
	const none = (
		<p className="px-2 py-6 text-center text-muted-foreground text-sm">
			{countries.length === 0
				? "No country has ranked players yet."
				: "No country with players matches that search."}
		</p>
	);
	const heads = (
		<div
			aria-hidden
			className="flex justify-between px-2 text-muted-foreground text-xs"
		>
			<span>Country</span>
			<span>Players</span>
		</div>
	);
	const list = (sheet: boolean) => (
		<ul
			aria-label="Countries with players"
			className={cn("space-y-0.5", sheet ? null : "max-h-72 overflow-y-auto")}
		>
			{matches.map((country) => {
				const active = country.code === selected;
				return (
					<li key={country.code}>
						<Link
							aria-current={active ? "page" : undefined}
							className={cn(
								"flex min-h-10 items-center gap-2 rounded-md px-2 py-1.5 text-sm outline-none transition-colors hover:bg-tint-strong focus-visible:ring-2 focus-visible:ring-ring",
								active && "bg-brand/15 font-semibold"
							)}
							href={hrefOf(country.code)}
							onClick={() => setOpen(false)}
							prefetch={false}
							scroll={false}
						>
							<span aria-hidden>{flagEmoji(country.code)}</span>
							<span className="min-w-0 flex-1 truncate">{country.name}</span>
							{active ? (
								<CheckIcon aria-hidden className="size-3.5 shrink-0" />
							) : null}
							<span className="shrink-0 text-muted-foreground text-xs tabular-nums">
								<Num value={country.players} />
								<span className="sr-only"> players</span>
							</span>
						</Link>
					</li>
				);
			})}
		</ul>
	);

	return (
		<PopoverSheet
			align="start"
			className="w-[min(20rem,calc(100vw-2rem))] gap-2 p-2"
			label={
				<>
					{selected ? (
						<>
							<span aria-hidden>{flagEmoji(selected)}</span>
							<span className="min-w-0 truncate">
								{current?.name ?? selected}
							</span>
							<span className="sr-only">, change country</span>
						</>
					) : (
						<span>Country</span>
					)}
					<ChevronDownIcon aria-hidden className="ml-auto size-4 sm:ml-0" />
				</>
			}
			onOpenChange={(next) => {
				setOpen(next);
				if (!next) {
					setQuery("");
				}
			}}
			open={open}
			title="Country"
			trigger={
				<button
					className={filterChipClass(
						selected !== null,
						"default",
						"w-full sm:w-auto"
					)}
					type="button"
				/>
			}
		>
			{(sheet) =>
				sheet ? (
					<>
						<div className="shrink-0 space-y-2 px-3 pb-1">
							{search}
							{status}
							{matches.length > 0 ? heads : null}
						</div>
						<SheetBody className="px-3 pt-1 pb-3">
							{matches.length === 0 ? none : list(true)}
						</SheetBody>
					</>
				) : (
					<>
						{search}
						{status}
						{matches.length === 0 ? (
							none
						) : (
							<>
								{heads}
								{list(false)}
							</>
						)}
					</>
				)
			}
		</PopoverSheet>
	);
}
