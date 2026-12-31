"use client";

// One search for every long list of the Mission Maker (#1618): attributes,
// conditions, settings, sounds. Type plain words or the game's own name, walk
// the results with the arrow keys, Enter picks. The list draws a part at a
// time, so it stays quick with every attribute in it.

import type { ItemStat } from "@hype/contracts/item-details";
import { type SearchIndex, search } from "@hype/contracts/mvm/catalog/search";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { Input } from "@hype/ui/components/input";
import { cn } from "@hype/ui/lib/utils";
import { CheckIcon } from "lucide-react";
import {
	type KeyboardEvent,
	type ReactNode,
	useDeferredValue,
	useId,
	useMemo,
	useState,
} from "react";

import { StatLines } from "@/components/tf2/stat-lines";
import { isSubmitEnter } from "@/lib/keys";

import { lookOf, OptionIcon } from "./look";
import { RafmodMark } from "./rafmod-mark";
import {
	type OptionSource,
	useOptionSource,
	useStandardOnly,
} from "./use-option-prefs";

const PAGE = 40;
const MAX_GROUPS = 40;
/** Stats of a weapon in its row; the rest is counted. */
const MAX_STATS = 4;
const TOUCH = "max-sm:h-11 pointer-coarse:h-11";

/** How one entry of the list looks. */
export interface PickerRow {
	/** Whether it is there already: shown with a check, not picked again. */
	added?: boolean;
	/** Short words beside it: the weapons it works on. */
	badges?: readonly string[];
	group: string;
	/** Its headline, in plain words. */
	label: string;
	means?: string;
	/** The name a mission file writes. */
	name: string;
	rafmod?: boolean;
	/** What it does, as TF2 lists it. */
	stats?: readonly ItemStat[];
}

const SOURCES: readonly { label: string; value: OptionSource }[] = [
	{ label: "All", value: "all" },
	{ label: "Standard", value: "standard" },
	{ label: "Rafmod", value: "rafmod" },
];

export interface SearchPickerProps<T> {
	/** Lifts what suits the robot at hand and what was picked lately. */
	boost?: (item: T) => number;
	description: string;
	/** A way in for a name the list does not have. */
	footer?: ReactNode;
	/** A picture of its own for an entry, in place of its family's icon. */
	iconOf?: (item: T) => ReactNode;
	index: SearchIndex<T>;
	/** Whether the list is still on its way. */
	loading?: boolean;
	onOpenChange: (open: boolean) => void;
	onPick: (item: T) => void;
	/** Takes what is typed as it is, for a name the list does not have. */
	onType?: (name: string) => void;
	open: boolean;
	placeholder?: string;
	rowOf: (item: T) => PickerRow;
	title: string;
	/** What a typed name that is not in the list means. */
	typeHint?: string;
}

function Row({
	active,
	icon,
	id,
	onHover,
	onPick,
	row,
}: {
	active: boolean;
	icon?: ReactNode;
	id: string;
	onHover: () => void;
	onPick: () => void;
	row: PickerRow;
}) {
	return (
		// biome-ignore lint/a11y/useKeyWithClickEvents: the search box above handles the keys for the whole list
		// biome-ignore lint/a11y/useFocusableInteractive: focus stays in the search box, aria-activedescendant points here
		<div
			aria-disabled={row.added}
			aria-selected={active}
			className={cn(
				"flex min-h-12 cursor-pointer items-center gap-3 rounded-lg px-2 py-1.5",
				active && "bg-tint-strong",
				row.added && "cursor-default opacity-60"
			)}
			id={id}
			onClick={row.added ? undefined : onPick}
			onPointerMove={active ? undefined : onHover}
			role="option"
		>
			{icon ?? <OptionIcon group={row.group} size="md" />}
			<span className="grid min-w-0 flex-1 gap-0.5">
				<span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
					<span className="font-medium text-sm">{row.label}</span>
					{row.rafmod ? <RafmodMark /> : null}
				</span>
				<span className="flex min-w-0 flex-wrap items-center gap-x-2 text-muted-foreground text-xs">
					{row.means && row.means !== row.label ? (
						<span>{row.means}</span>
					) : null}
					{row.name === row.label ? null : (
						<span className="min-w-0 truncate opacity-80">{row.name}</span>
					)}
				</span>
				{row.stats ? (
					<StatLines
						className="mt-0.5 justify-self-start px-2 py-1 text-xs"
						label="What it does"
						max={MAX_STATS}
						stats={row.stats}
					/>
				) : null}
			</span>
			{row.badges?.length ? (
				<span className="hidden max-w-40 flex-wrap justify-end gap-1 sm:flex">
					{row.badges.slice(0, 3).map((badge) => (
						<span
							className="rounded-md bg-tint px-1.5 py-0.5 text-xs capitalize"
							key={badge}
						>
							{badge}
						</span>
					))}
				</span>
			) : null}
			{row.added ? (
				<CheckIcon aria-label="Added" className="size-4 shrink-0" />
			) : null}
		</div>
	);
}

function Chip({
	children,
	on,
	onClick,
}: {
	children: ReactNode;
	on: boolean;
	onClick: () => void;
}) {
	return (
		<Button
			aria-pressed={on}
			className={cn(
				"gap-1.5",
				TOUCH,
				on && "bg-brand/20 ring-2 ring-brand-text"
			)}
			onClick={onClick}
			size="sm"
			variant="outline"
		>
			{children}
		</Button>
	);
}

/** After the list: that it is empty, and a way to use what is typed. */
function ListEnd({
	count,
	hint,
	loading,
	onUse,
	text,
}: {
	count: number;
	hint?: string;
	loading: boolean;
	onUse?: () => void;
	text: string;
}) {
	return (
		<>
			{count === 0 && !loading ? (
				<p className="p-2 text-muted-foreground text-sm">
					{text || !onUse
						? "Nothing by that name. Try another word."
						: "Nothing here yet. Type a name."}
				</p>
			) : null}
			{onUse && text ? (
				<div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 px-2 pb-2">
					<Button
						className={cn("min-w-0 max-w-full", TOUCH)}
						onClick={onUse}
						variant="outline"
					>
						<span className="truncate">Use “{text}”</span>
					</Button>
					{hint ? (
						<span className="min-w-48 flex-1 text-muted-foreground text-xs">
							{hint}
						</span>
					) : null}
				</div>
			) : null}
		</>
	);
}

const fits = (row: PickerRow, source: OptionSource, group: string | null) =>
	(source === "all" || (source === "rafmod") === Boolean(row.rafmod)) &&
	(group === null || row.group === group);

/** All, the game's own or Rafmod's; or the way back from hiding Rafmod's. */
function SourceChips({ onChange }: { onChange: () => void }) {
	const [standardOnly, setStandardOnly] = useStandardOnly();
	const [picked, setPicked] = useOptionSource();
	if (standardOnly) {
		return (
			<Chip
				on={false}
				onClick={() => {
					setStandardOnly(false);
					onChange();
				}}
			>
				<RafmodMark className="-ml-1" tip="" />
				Show Rafmod options
			</Chip>
		);
	}
	return SOURCES.map(({ label, value }) => (
		<Chip
			key={value}
			on={picked === value}
			onClick={() => {
				setPicked(value);
				onChange();
			}}
		>
			{value === "rafmod" ? <RafmodMark className="-ml-1" tip="" /> : null}
			{label}
		</Chip>
	));
}

/** What the filter shows of this list: one without Rafmod options has none. */
function useSource(hasRafmod: boolean): OptionSource {
	const [standardOnly] = useStandardOnly();
	const [picked] = useOptionSource();
	if (!hasRafmod) {
		return "all";
	}
	return standardOnly ? "standard" : picked;
}

function PickerBody<T>({
	boost,
	description,
	footer,
	iconOf,
	index,
	loading = false,
	onOpenChange,
	onPick,
	onType,
	placeholder = "Search",
	rowOf,
	title,
	typeHint,
}: SearchPickerProps<T>) {
	const listId = useId();
	const hasRafmod = useMemo(
		() => index.entries.some(({ item }) => rowOf(item).rafmod),
		[index, rowOf]
	);
	const source = useSource(hasRafmod);
	const [q, setQ] = useState("");
	const [group, setGroup] = useState<string | null>(null);
	const [active, setActive] = useState(0);
	const [limit, setLimit] = useState(PAGE);
	const words = useDeferredValue(q);
	const answers = useMemo(
		() => search(index, words, { boost }),
		[boost, index, words]
	);
	const rows = useMemo(
		() => answers.map((item) => ({ item, row: rowOf(item) })),
		[answers, rowOf]
	);
	const found = rows.filter(({ row }) => fits(row, source, group));
	const groups = [
		...new Set(
			index.entries
				.map(({ item }) => rowOf(item))
				.filter((row) => fits(row, source, null))
				.map((row) => row.group)
		),
	].sort((a, b) => lookOf(a).label.localeCompare(lookOf(b).label));
	const restart = () => {
		setActive(0);
		setLimit(PAGE);
	};
	const rowId = (at: number) => `${listId}-${at}`;
	const go = (to: number) => {
		const at = Math.min(Math.max(to, 0), found.length - 1);
		setActive(at);
		if (at >= limit - 1) {
			setLimit(at + PAGE);
		}
		document.getElementById(rowId(at))?.scrollIntoView({ block: "nearest" });
	};
	const pick = (at: number) => {
		const entry = found[at];
		if (entry && !entry.row.added) {
			onOpenChange(false);
			onPick(entry.item);
		}
	};
	const typed = q.trim();
	const isListed = found.some(
		({ row }) => row.name.toLowerCase() === typed.toLowerCase()
	);
	const takeTyped =
		onType && !isListed
			? () => {
					onOpenChange(false);
					onType(typed);
				}
			: undefined;
	const onKeyDown = (event: KeyboardEvent) => {
		const moves: Readonly<Record<string, number>> = {
			ArrowDown: active + 1,
			ArrowUp: active - 1,
			PageDown: active + 8,
			PageUp: active - 8,
		};
		const to = moves[event.key];
		if (to !== undefined) {
			event.preventDefault();
			go(to);
		} else if (isSubmitEnter(event)) {
			event.preventDefault();
			if (found.length === 0 && typed) {
				takeTyped?.();
			} else {
				pick(active);
			}
		}
	};
	return (
		<>
			<DialogHeader className="gap-2 bg-popover pb-1">
				<DialogTitle>{title}</DialogTitle>
				<DialogDescription className="max-md:sr-only">
					{description}
				</DialogDescription>
				<Input
					aria-activedescendant={found.length > 0 ? rowId(active) : undefined}
					aria-autocomplete="list"
					aria-controls={listId}
					aria-expanded
					aria-label={title}
					autoFocus
					className="h-10 max-sm:h-11"
					onChange={(event) => {
						setQ(event.target.value);
						restart();
					}}
					onKeyDown={onKeyDown}
					placeholder={placeholder}
					role="combobox"
					spellCheck={false}
					value={q}
				/>
				<div className="flex flex-wrap items-center gap-1.5">
					{hasRafmod ? (
						<SourceChips
							onChange={() => {
								setGroup(null);
								restart();
							}}
						/>
					) : null}
					<span
						className="ml-auto text-muted-foreground text-xs tabular-nums"
						role="status"
					>
						{loading ? "Loading…" : `${found.length} found`}
					</span>
				</div>
				{groups.length > 1 && groups.length <= MAX_GROUPS ? (
					<div className="-mx-1 flex gap-1.5 overflow-x-auto p-1">
						{groups.map((name) => (
							<Chip
								key={name}
								on={group === name}
								onClick={() => {
									setGroup(group === name ? null : name);
									restart();
								}}
							>
								<OptionIcon className="-ml-1.5 size-5" group={name} />
								{lookOf(name).label}
							</Chip>
						))}
					</div>
				) : null}
			</DialogHeader>
			<div className="-mx-1 grid content-start gap-2 px-1 md:min-h-0 md:flex-1 md:overflow-y-auto md:overscroll-contain">
				<div aria-label={title} id={listId} role="listbox">
					{found.slice(0, limit).map(({ item, row }, at) => (
						<Row
							active={at === active}
							icon={iconOf?.(item)}
							id={rowId(at)}
							key={`${row.name}:${row.group}`}
							onHover={() => setActive(at)}
							onPick={() => pick(at)}
							row={row}
						/>
					))}
				</div>
				{found.length > limit ? (
					<Button
						className={TOUCH}
						onClick={() => setLimit(limit + PAGE * 2)}
						variant="outline"
					>
						Show more
					</Button>
				) : null}
				<ListEnd
					count={found.length}
					hint={typeHint}
					loading={loading}
					onUse={takeTyped}
					text={typed}
				/>
				{footer}
			</div>
		</>
	);
}

export function SearchPicker<T>(props: SearchPickerProps<T>) {
	return (
		<Dialog onOpenChange={props.onOpenChange} open={props.open}>
			<DialogContent className="gap-3 sm:max-w-2xl md:flex md:h-[min(85dvh,44rem)] md:flex-col">
				{props.open ? <PickerBody {...props} /> : null}
			</DialogContent>
		</Dialog>
	);
}
