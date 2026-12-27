// The search over every setting, in the Settings page's header, as on
// titan.tf's settings pages: while something is typed its results stand in
// for the page, grouped by section with the matched words marked; picking one
// scrolls to its row and lights it up. `/` jumps to the box, Escape clears it,
// Enter opens the first result. The query is kept in the page's history entry,
// so Back and Forward bring the results back.
import { scrollBehavior } from "@hype/site/lib/a11y";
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
import { ChevronRightIcon, SearchIcon, SearchXIcon, XIcon } from "lucide-react";
import {
	type ReactNode,
	type RefObject,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";

import { markOfSetting } from "../lib/setting-dates";
import {
	type Range,
	SETTINGS,
	type SettingKey,
	searchSettings,
	settingAnchor,
} from "../lib/settings-index";
import { NewSetting } from "./new-setting";

/** How long a row found by the search stays lit after the jump. */
const FLASH_MS = 1800;
const FLASH = [
	"rounded-md",
	"bg-brand/10",
	"outline-2",
	"outline-brand/50",
	"outline-offset-2",
];
/** How long to wait for the row to be drawn before giving up. */
const WAIT_MS = 3000;

interface HistoryState {
	settingsQuery?: unknown;
}

const queryInHistory = () => {
	const saved = (window.history.state as HistoryState | null)?.settingsQuery;
	return typeof saved === "string" ? saved : "";
};

/** Keeps the query in this history entry (nav-history.ts keeps its `idx`). */
function writeQuery(query: string) {
	const state = (window.history.state as Record<string, unknown> | null) ?? {};
	window.history.replaceState(
		{ ...state, settingsQuery: query || undefined },
		"",
		window.location.href
	);
}

const isTyping = (target: EventTarget | null) =>
	target instanceof HTMLElement &&
	(target.isContentEditable ||
		["INPUT", "SELECT", "TEXTAREA"].includes(target.tagName));

/** Scrolls to a setting's row once it is drawn, and lights it up. */
function reveal(key: SettingKey) {
	const started = performance.now();
	let frame = 0;
	let flash: ReturnType<typeof setTimeout> | undefined;
	const tick = () => {
		const row = document.getElementById(settingAnchor(key));
		if (!row?.offsetParent) {
			if (performance.now() - started < WAIT_MS) {
				frame = requestAnimationFrame(tick);
			}
			return;
		}
		row.scrollIntoView({
			behavior: scrollBehavior(),
			block: "center",
		});
		row.classList.add(...FLASH);
		flash = setTimeout(() => row.classList.remove(...FLASH), FLASH_MS);
	};
	frame = requestAnimationFrame(tick);
	return () => {
		cancelAnimationFrame(frame);
		clearTimeout(flash);
		document.getElementById(settingAnchor(key))?.classList.remove(...FLASH);
	};
}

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

function SearchBox({
	input,
	onChange,
	onOpenFirst,
	query,
}: {
	input: RefObject<HTMLInputElement | null>;
	onChange: (query: string) => void;
	onOpenFirst: () => void;
	query: string;
}) {
	return (
		<search className="w-64 max-w-full">
			<InputGroup className="h-9">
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
						} else if (
							event.key === "Enter" &&
							!event.nativeEvent.isComposing
						) {
							event.preventDefault();
							onOpenFirst();
						}
					}}
					placeholder="Search settings"
					ref={input}
					value={query}
				/>
				<InputGroupAddon align="inline-end">
					{query ? (
						<InputGroupButton
							aria-label="Clear search"
							onClick={() => {
								onChange("");
								input.current?.focus();
							}}
							size="icon-xs"
						>
							<XIcon />
						</InputGroupButton>
					) : (
						<Kbd>/</Kbd>
					)}
				</InputGroupAddon>
			</InputGroup>
		</search>
	);
}

/**
 * The search box for the page header, and what stands in for the page's
 * sections while something is typed (`searching`; the sections are hidden,
 * not removed, so their state stays). `shown` leaves out rows the page does
 * not show right now.
 */
export function useSettingsSearch(shown: (key: SettingKey) => boolean) {
	const input = useRef<HTMLInputElement>(null);
	const [query, setQuery] = useState(queryInHistory);
	const [target, setTarget] = useState<{ key: SettingKey } | null>(null);
	const groups = useMemo(() => searchSettings(query, shown), [query, shown]);
	const count = groups.reduce((sum, group) => sum + group.matches.length, 0);
	const searching = query.trim() !== "";

	useEffect(() => {
		const sync = () => setQuery(queryInHistory());
		window.addEventListener("popstate", sync);
		return () => window.removeEventListener("popstate", sync);
	}, []);

	useEffect(() => (target ? reveal(target.key) : undefined), [target]);

	useEffect(() => {
		const onKey = (event: KeyboardEvent) => {
			if (
				event.key === "/" &&
				!(event.metaKey || event.ctrlKey || event.altKey) &&
				!isTyping(event.target)
			) {
				event.preventDefault();
				input.current?.focus();
				input.current?.select();
			}
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, []);

	const change = (next: string) => {
		setQuery(next);
		writeQuery(next.trim() ? next : "");
	};
	const open = (key: SettingKey) => {
		change("");
		// A new object each time: picking the same row again lights it again.
		setTarget({ key });
	};
	const clear = () => {
		change("");
		input.current?.focus();
	};
	const first = groups[0]?.matches[0]?.key;

	// The count is read out from beside the box, so the page body starts
	// with the results (or the sections) and nothing else.
	const box = (
		<>
			<SearchBox
				input={input}
				onChange={change}
				onOpenFirst={() => (first ? open(first) : undefined)}
				query={query}
			/>
			<p aria-live="polite" className="sr-only" role="status">
				{searching ? `${count} ${count === 1 ? "setting" : "settings"}` : ""}
			</p>
		</>
	);
	if (!searching) {
		return { box, results: null, searching };
	}
	const results =
		count === 0 ? (
			<Empty className="col-span-full max-w-3xl border">
				<EmptyHeader>
					<EmptyMedia variant="icon">
						<SearchXIcon />
					</EmptyMedia>
					<EmptyTitle>No settings match “{query.trim()}”</EmptyTitle>
					<EmptyDescription>
						Try another word, like theme, tray or downloads.
					</EmptyDescription>
				</EmptyHeader>
				<EmptyContent>
					<Button onClick={clear} size="sm" variant="outline">
						Clear search
					</Button>
				</EmptyContent>
			</Empty>
		) : (
			<div className="col-span-full max-w-3xl">
				{groups.map((group) => (
					<section aria-label={group.title} className="pb-4" key={group.title}>
						<h2 className="pb-1 font-medium text-muted-foreground text-xs uppercase tracking-wider">
							{group.title}
						</h2>
						<ul className="-mx-2.5">
							{group.matches.map(({ description, key, label }) => (
								<li key={key}>
									<button
										className="flex min-h-11 w-full items-center gap-3 rounded-md px-2.5 py-2 text-left outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
										onClick={() => open(key)}
										type="button"
									>
										<span className="min-w-0 flex-1">
											<span className="flex items-center gap-2 font-medium text-sm">
												<span>
													<Marked ranges={label} text={SETTINGS[key].label} />
												</span>
												<NewSetting id={markOfSetting(key)} still />
											</span>
											<span className="line-clamp-2 block text-muted-foreground text-xs">
												<Marked
													ranges={description}
													text={SETTINGS[key].description}
												/>
											</span>
										</span>
										<ChevronRightIcon
											aria-hidden="true"
											className="size-4 shrink-0 text-muted-foreground"
										/>
									</button>
								</li>
							))}
						</ul>
					</section>
				))}
			</div>
		);
	return { box, results, searching };
}
