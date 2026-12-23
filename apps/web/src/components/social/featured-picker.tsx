"use client";

// A picker for what a profile features (#1430): choose from what you have and
// put it in order, the way the featured stats work (#963). Move buttons
// reorder, so it works by keyboard and touch alike. A dialog on a computer, a
// sheet of half the screen on a phone.
import {
	BottomSheet,
	SheetBody,
	SheetFooter,
} from "@hype/ui/components/bottom-sheet";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { Input } from "@hype/ui/components/input";
import { useIsMobile } from "@hype/ui/hooks/use-mobile";
import { cn } from "@hype/ui/lib/utils";
import {
	ArrowDownIcon,
	ArrowUpIcon,
	CheckIcon,
	PlusIcon,
	XIcon,
} from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";

export interface FeaturedOption {
	/** The picture at the start of its row. */
	art: ReactNode;
	/** One short line under the name. */
	detail?: string;
	/** The heading it stands under. */
	group: string;
	id: string;
	label: string;
}

/** With more options than this, a search box shows. */
const SEARCH_FROM = 24;

const same = (a: readonly string[], b: readonly string[]) =>
	a.length === b.length && a.every((id, i) => id === b[i]);

function Words({ option }: { option: FeaturedOption }) {
	return (
		<span className="min-w-0 flex-1">
			<span className="block truncate font-medium text-sm">{option.label}</span>
			{option.detail ? (
				<span className="block truncate text-muted-foreground text-xs">
					{option.detail}
				</span>
			) : null}
		</span>
	);
}

/** What is picked, in order, each with move and remove buttons. */
function Chosen({
	empty,
	onChange,
	picked,
}: {
	empty: string;
	onChange: (ids: string[], said: string, focus?: string) => void;
	picked: FeaturedOption[];
}) {
	const ids = picked.map(({ id }) => id);
	const move = (option: FeaturedOption, from: number, to: number) => {
		const next = ids.filter((id) => id !== option.id);
		next.splice(to, 0, option.id);
		const dir = to < from ? "up" : "down";
		// At the end of the list that button is off: keep focus on the other.
		const edge = to === 0 || to === ids.length - 1;
		const opposite = dir === "up" ? "down" : "up";
		onChange(
			next,
			`${option.label} moved to ${to + 1} of ${ids.length}`,
			`featured-${option.id}-${edge ? opposite : dir}`
		);
	};
	if (picked.length === 0) {
		return (
			<p className="rounded-xl bg-tint px-3 py-4 text-center text-muted-foreground text-sm">
				{empty}
			</p>
		);
	}
	return (
		<ol aria-label="Picked, in order" className="space-y-1.5">
			{picked.map((option, i) => (
				<li
					className="flex items-center gap-2 rounded-xl bg-muted py-1.5 pr-1.5 pl-3"
					key={option.id}
				>
					<span className="w-4 shrink-0 text-muted-foreground text-xs tabular-nums">
						{i + 1}
					</span>
					{option.art}
					<Words option={option} />
					<Button
						aria-label={`Move ${option.label} up`}
						disabled={i === 0}
						id={`featured-${option.id}-up`}
						onClick={() => move(option, i, i - 1)}
						size="icon-sm"
						variant="ghost"
					>
						<ArrowUpIcon />
					</Button>
					<Button
						aria-label={`Move ${option.label} down`}
						disabled={i === picked.length - 1}
						id={`featured-${option.id}-down`}
						onClick={() => move(option, i, i + 1)}
						size="icon-sm"
						variant="ghost"
					>
						<ArrowDownIcon />
					</Button>
					<Button
						aria-label={`Remove ${option.label}`}
						onClick={() =>
							onChange(
								ids.filter((id) => id !== option.id),
								`${option.label} removed`
							)
						}
						size="icon-sm"
						variant="ghost"
					>
						<XIcon />
					</Button>
				</li>
			))}
		</ol>
	);
}

/** One option: press it to add it to the end, again to take it off. */
function Choice({
	full,
	onToggle,
	option,
	picked,
}: {
	full: boolean;
	onToggle: (option: FeaturedOption) => void;
	option: FeaturedOption;
	picked: boolean;
}) {
	const Mark = picked ? CheckIcon : PlusIcon;
	return (
		<button
			aria-pressed={picked}
			className={cn(
				"flex w-full min-w-0 items-center gap-2 rounded-xl px-2.5 py-1.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50",
				picked
					? "bg-muted ring-2 ring-foreground ring-inset"
					: "bg-tint hover:bg-muted disabled:hover:bg-tint"
			)}
			disabled={full && !picked}
			onClick={() => onToggle(option)}
			type="button"
		>
			{option.art}
			<Words option={option} />
			<Mark aria-hidden="true" className="size-4 shrink-0" />
		</button>
	);
}

/** Everything there is to pick, by group, with a search box when it is long. */
function Choices({
	full,
	ids,
	onToggle,
	options,
}: {
	full: boolean;
	ids: readonly string[];
	onToggle: (option: FeaturedOption) => void;
	options: readonly FeaturedOption[];
}) {
	const [search, setSearch] = useState("");
	const words = search.trim().toLowerCase();
	const found = words
		? options.filter(({ group, label }) =>
				`${label} ${group}`.toLowerCase().includes(words)
			)
		: options;
	const groups = [...new Set(found.map(({ group }) => group))];
	return (
		<div className="space-y-4">
			{options.length > SEARCH_FROM ? (
				<Input
					aria-label="Search"
					onChange={(event) => setSearch(event.target.value)}
					placeholder="Search"
					type="search"
					value={search}
				/>
			) : null}
			{found.length === 0 ? (
				<p className="text-center text-muted-foreground text-sm">
					Nothing matches.
				</p>
			) : null}
			{groups.map((group) => (
				<section aria-label={group} key={group}>
					<h3 className="mb-1.5 font-semibold text-muted-foreground text-xs">
						{group}
					</h3>
					<ul className="grid grid-cols-1 gap-1.5 sm:grid-cols-3 min-[400px]:grid-cols-2">
						{found
							.filter((option) => option.group === group)
							.map((option) => (
								<li className="min-w-0" key={option.id}>
									<Choice
										full={full}
										onToggle={onToggle}
										option={option}
										picked={ids.includes(option.id)}
									/>
								</li>
							))}
					</ul>
				</section>
			))}
		</div>
	);
}

export function FeaturedPicker({
	description,
	empty,
	failed,
	max,
	onOpenChange,
	onRetry,
	onSave,
	open,
	options,
	saved,
	saving,
	title,
}: {
	description: string;
	/** Shown in place of the list when nothing is picked. */
	empty: string;
	/** What you have could not be read. */
	failed: boolean;
	max: number;
	onOpenChange: (open: boolean) => void;
	onRetry: () => void;
	/** Saves the ids in order; none is the automatic set. */
	onSave: (ids: string[]) => void;
	open: boolean;
	/** Everything you can pick; null while it loads. */
	options: readonly FeaturedOption[] | null;
	/** The saved choice; empty: automatic. */
	saved: readonly string[];
	saving: boolean;
	title: string;
}) {
	const phone = useIsMobile();
	// What is being arranged; null: the saved choice.
	const [draft, setDraft] = useState<string[] | null>(null);
	const [said, setSaid] = useState("");
	const [focus, setFocus] = useState<string | null>(null);

	useEffect(() => {
		if (focus) {
			document.getElementById(focus)?.focus();
			setFocus(null);
		}
	}, [focus]);
	// A closed picker forgets what was being arranged.
	useEffect(() => {
		if (!open) {
			setDraft(null);
			setSaid("");
		}
	}, [open]);

	const byId = new Map((options ?? []).map((option) => [option.id, option]));
	const picked = (draft ?? saved).flatMap((id) => byId.get(id) ?? []);
	const ids = picked.map(({ id }) => id);
	const change = (next: string[], text: string, at?: string) => {
		setDraft(next);
		setSaid(text);
		setFocus(at ?? null);
	};
	const toggle = (option: FeaturedOption) => {
		if (ids.includes(option.id)) {
			change(
				ids.filter((id) => id !== option.id),
				`${option.label} removed`
			);
			return;
		}
		change(
			[...ids, option.id],
			`${option.label} added, ${ids.length + 1} of ${max}`
		);
	};

	let body = (
		<p
			aria-busy="true"
			className="py-6 text-center text-muted-foreground text-sm"
		>
			Loading…
		</p>
	);
	if (options) {
		body = (
			<div className="space-y-5">
				<Chosen empty={empty} onChange={change} picked={picked} />
				<Choices
					full={ids.length >= max}
					ids={ids}
					onToggle={toggle}
					options={options}
				/>
				<p aria-live="polite" className="sr-only" role="status">
					{said}
				</p>
			</div>
		);
	} else if (failed) {
		body = (
			<div className="space-y-3 py-6 text-center">
				<p className="text-muted-foreground text-sm">
					This could not be loaded.
				</p>
				<Button onClick={onRetry} size="sm" variant="outline">
					Try again
				</Button>
			</div>
		);
	}

	const busy = saving || !options;
	const footer = (
		<>
			<span className="text-muted-foreground text-sm tabular-nums">
				{ids.length} of {max}
			</span>
			<span className="flex gap-2">
				<Button
					disabled={busy || saved.length === 0}
					onClick={() => onSave([])}
					title="Let the site choose"
					variant="ghost"
				>
					Use automatic
				</Button>
				<Button
					disabled={busy || ids.length === 0 || same(ids, saved)}
					onClick={() => onSave(ids)}
				>
					Save
				</Button>
			</span>
		</>
	);

	if (phone) {
		return (
			<BottomSheet onOpenChange={onOpenChange} open={open} title={title}>
				<SheetBody className="px-4 py-3">{body}</SheetBody>
				<SheetFooter className="flex items-center justify-between gap-3 px-4">
					{footer}
				</SheetFooter>
			</BottomSheet>
		);
	}
	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent className="gap-4 p-6 sm:max-w-2xl">
				<DialogHeader>
					<DialogTitle>{title}</DialogTitle>
					<DialogDescription>{description}</DialogDescription>
				</DialogHeader>
				<div className="-m-1 max-h-[min(32rem,65dvh)] overflow-y-auto overscroll-contain p-1">
					{body}
				</div>
				<div className="flex items-center justify-between gap-3">{footer}</div>
			</DialogContent>
		</Dialog>
	);
}
