"use client";

import { Card } from "@hype/ui/components/card";
import { ChevronRightIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";

import { NewBadge } from "@/components/site/new-badge";
import { useMe } from "@/hooks/use-me";
import { anchorOf, reveal } from "@/lib/reveal-anchor";
import {
	entryHref,
	type Range,
	type SettingsEntry,
	searchSettings,
	settingsEntries,
} from "@/lib/settings-index";
import { onRevealSetting, takeRevealSetting } from "@/lib/settings-reveal";

import {
	NoSettingsMatch,
	queryInUrl,
	SettingsSearchBox,
	writeQuery,
} from "./settings-search-box";

/** A text with the matched parts marked. */
function Marked({ ranges, text }: { ranges: Range[]; text: string }) {
	const parts: ReactNode[] = [];
	let at = 0;
	for (const [start, end] of ranges) {
		parts.push(text.slice(at, start));
		parts.push(
			<mark
				className="rounded-sm bg-brand/20 text-inherit"
				key={`${start}-${end}`}
			>
				{text.slice(start, end)}
			</mark>
		);
		at = end;
	}
	parts.push(text.slice(at));
	return <>{parts}</>;
}

/**
 * The search over every setting, at the top of the settings pages. While
 * something is typed its results stand in for the page; picking one goes to
 * its tab and lights the setting up. `/` jumps to the box.
 */
export function SettingsSearch({ children }: { children: ReactNode }) {
	const params = useSearchParams();
	const pathname = usePathname();
	const router = useRouter();
	const input = useRef<HTMLInputElement>(null);
	const [query, setQuery] = useState(() => params.get("q") ?? "");
	const [target, setTarget] = useState<Pick<
		SettingsEntry,
		"anchor" | "card"
	> | null>(null);
	const staff = Boolean(useMe().data?.twoStep);
	const groups = useMemo(
		() => searchSettings(query, settingsEntries(staff)),
		[query, staff]
	);
	const count = groups.reduce((sum, group) => sum + group.matches.length, 0);
	const searching = query.trim() !== "";

	// Another tab, the open tab pressed again, or Back and Forward: the query
	// of the address now shown. Spaces alone stay out of the address.
	const inAddress = params.get("q") ?? "";
	// biome-ignore lint/correctness/useExhaustiveDependencies: read again on every tab, whose address may have no query.
	useEffect(() => {
		const sync = () =>
			setQuery((typed) => {
				const next = queryInUrl();
				return next || typed.trim() ? next : typed;
			});
		sync();
		window.addEventListener("popstate", sync);
		return () => window.removeEventListener("popstate", sync);
	}, [inAddress, pathname]);

	// Straight to a setting picked in the ⌘K command menu, or from a shared
	// link. Picked while a settings page is open, it comes as a request.
	useEffect(() => {
		const picked = takeRevealSetting();
		const anchor = anchorOf(window.location.hash);
		if (picked) {
			setTarget(picked);
		} else if (anchor) {
			setTarget({ anchor });
		}
		return onRevealSetting((next) => {
			setQuery("");
			setTarget({ ...next });
		});
	}, []);

	useEffect(() => (target ? reveal(target) : undefined), [target]);

	const change = (next: string) => {
		setQuery(next);
		writeQuery(next.trim() ? next : "");
	};
	const open = (entry: SettingsEntry) => {
		setQuery("");
		setTarget({ anchor: entry.anchor, card: entry.card });
	};
	const first = groups[0]?.matches[0]?.entry;

	return (
		<>
			<SettingsSearchBox
				inputRef={input}
				onChange={change}
				onEnter={
					first
						? () => {
								open(first);
								router.push(entryHref(first) as Route);
							}
						: undefined
				}
				query={query}
			/>
			<p aria-live="polite" className="sr-only" role="status">
				{searching ? `${count} ${count === 1 ? "setting" : "settings"}` : ""}
			</p>
			{searching && count === 0 ? (
				<NoSettingsMatch
					hint="Try another word, like volume, privacy or theme."
					onClear={() => {
						change("");
						input.current?.focus();
					}}
					query={query}
				/>
			) : null}
			{searching && count > 0 ? (
				<Card className="gap-0 py-2" size="sm">
					{groups.map((group) => (
						<section aria-label={group.title} key={group.title}>
							<h2 className="px-4 pt-3 pb-1 font-medium text-muted-foreground text-xs">
								{group.title}
							</h2>
							<ul className="px-1.5">
								{group.matches.map(({ description, entry, label }) => (
									<li key={`${entry.anchor ?? entry.card}-${entry.label}`}>
										<Link
											className="flex min-h-11 items-center gap-3 rounded-md px-2.5 py-2 outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
											href={entryHref(entry) as Route}
											onClick={() => open(entry)}
										>
											<span className="min-w-0 flex-1">
												<span className="block font-medium text-sm">
													<Marked ranges={label} text={entry.label} />
													<NewBadge
														anchor={entry.anchor ?? entry.card}
														className="ml-2 align-middle"
														still
													/>
												</span>
												{entry.description ? (
													<span className="line-clamp-2 block text-muted-foreground text-xs">
														<Marked
															ranges={description}
															text={entry.description}
														/>
													</span>
												) : null}
											</span>
											<ChevronRightIcon
												aria-hidden="true"
												className="size-4 shrink-0 text-muted-foreground"
											/>
										</Link>
									</li>
								))}
							</ul>
						</section>
					))}
				</Card>
			) : null}
			<div className="min-w-0 space-y-4" hidden={searching}>
				{children}
			</div>
		</>
	);
}
