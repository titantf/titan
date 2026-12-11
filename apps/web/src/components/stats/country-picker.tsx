"use client";

import { Input } from "@hype/ui/components/input";
import {
	Popover,
	PopoverContent,
	PopoverTrigger,
} from "@hype/ui/components/popover";
import { cn } from "@hype/ui/lib/utils";
import { CheckIcon, ChevronDownIcon, SearchIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { FormEvent } from "react";
import { useMemo, useState } from "react";

import { formatNumber } from "@/lib/format";
import type { CountryOption } from "./board-scope";
import { boardHref, filterCountries } from "./board-scope";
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

	return (
		<Popover
			onOpenChange={(next) => {
				setOpen(next);
				if (!next) {
					setQuery("");
				}
			}}
			open={open}
		>
			<PopoverTrigger
				render={
					<button
						className={cn(
							"focus-visible:ring-ring focus-visible:ring-offset-background inline-flex h-9 w-full items-center gap-1.5 rounded-full px-3.5 text-sm transition-colors outline-none focus-visible:ring-2 focus-visible:ring-offset-2 sm:w-auto",
							selected
								? "bg-brand text-brand-foreground font-semibold"
								: "bg-tint text-foreground hover:bg-tint-strong"
						)}
						type="button"
					/>
				}
			>
				{selected ? (
					<>
						<CheckIcon aria-hidden className="size-3.5" />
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
			</PopoverTrigger>
			<PopoverContent
				align="start"
				className="w-[min(20rem,calc(100vw-2rem))] gap-2 p-2"
			>
				<form className="relative" onSubmit={openFirst}>
					<SearchIcon
						aria-hidden
						className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2"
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
				<p aria-atomic="true" className="sr-only" role="status">
					{matches.length === 1
						? "1 country"
						: `${formatNumber(matches.length)} countries`}
				</p>
				{matches.length === 0 ? (
					<p className="text-muted-foreground px-2 py-6 text-center text-sm">
						{countries.length === 0
							? "No country has ranked players yet."
							: "No country with players matches that search."}
					</p>
				) : (
					<>
						<div
							aria-hidden
							className="text-muted-foreground flex justify-between px-2 text-xs"
						>
							<span>Country</span>
							<span>Players</span>
						</div>
						<ul
							aria-label="Countries with players"
							className="max-h-72 space-y-0.5 overflow-y-auto"
						>
							{matches.map((country) => {
								const active = country.code === selected;
								return (
									<li key={country.code}>
										<Link
											aria-current={active ? "page" : undefined}
											className={cn(
												"hover:bg-tint-strong focus-visible:ring-ring flex min-h-10 items-center gap-2 rounded-md px-2 py-1.5 text-sm transition-colors outline-none focus-visible:ring-2",
												active && "bg-brand/15 font-semibold"
											)}
											href={hrefOf(country.code)}
											onClick={() => setOpen(false)}
											prefetch={false}
											scroll={false}
										>
											<span aria-hidden>{flagEmoji(country.code)}</span>
											<span className="min-w-0 flex-1 truncate">
												{country.name}
											</span>
											{active ? (
												<CheckIcon aria-hidden className="size-3.5 shrink-0" />
											) : null}
											<span className="text-muted-foreground shrink-0 text-xs tabular-nums">
												{formatNumber(country.players)}
												<span className="sr-only"> players</span>
											</span>
										</Link>
									</li>
								);
							})}
						</ul>
					</>
				)}
			</PopoverContent>
		</Popover>
	);
}
