"use client";

import { BottomSheet, SheetBody } from "@hype/ui/components/bottom-sheet";
import { type OptionMark, OptionSign } from "@hype/ui/components/option-row";
import {
	Select,
	SelectContent,
	SelectGroup,
	SelectItem,
	SelectLabel,
	SelectTrigger,
	SelectValue,
	selectTriggerClass,
} from "@hype/ui/components/select";
import { useIsMobile } from "@hype/ui/hooks/use-mobile";
import { cn } from "cn";
import { CheckIcon, ChevronDownIcon } from "lucide-react";
import {
	type ComponentProps,
	type KeyboardEvent,
	type ReactNode,
	useId,
	useRef,
	useState,
} from "react";

/*
 * Pick one of a list: the site's own menu on a computer or tablet, a bottom
 * drawer on a phone. It takes the place of the browser's `<select>`, which
 * opens as a plain grey list (native-select-guard.test.ts in apps/web keeps
 * that one out). A `<Label htmlFor>` or an `aria-label` names it as usual, and
 * the drawer takes that name as its title.
 *
 * `className` goes on the button; the button fills its place unless told
 * otherwise.
 */

export interface PickOption<T extends string = string> {
	/** Shown, but cannot be picked: `note` says why. */
	disabled?: boolean;
	/** A small picture before the label, and in the button once picked. */
	icon?: ReactNode;
	label: string;
	/** The dot of a quality or rarity (#2008), where a picture would be. */
	mark?: OptionMark | undefined;
	/** A short line after the label ("Titan+ only"). */
	note?: string | null;
	/** Shown when the pointer rests on the option. */
	title?: string | null;
	value: T;
}

export interface PickGroup<T extends string = string> {
	label: string;
	options: readonly PickOption<T>[];
}

export type PickOptions<T extends string = string> = readonly (
	| PickOption<T>
	| PickGroup<T>
)[];

type TriggerProps = Omit<
	ComponentProps<"button">,
	"children" | "name" | "onChange" | "ref" | "type" | "value"
>;

interface OptionSelectProps<T extends string> extends TriggerProps {
	/** Sent with the form under this name, and checked when `required`. */
	name?: string;
	onValueChange: (value: T) => void;
	options: PickOptions<T>;
	/** Shown while the value is none of the options. */
	placeholder?: string;
	required?: boolean;
	value: T | "";
}

const isGroup = <T extends string>(
	entry: PickOption<T> | PickGroup<T>
): entry is PickGroup<T> => "options" in entry;

/** What stands before the label: its own picture, or its dot. */
const signOf = (option: PickOption | undefined): ReactNode =>
	option?.icon ?? (option?.mark ? <OptionSign mark={option.mark} /> : null);

/** The groups of a list; options outside a group make groups without a name. */
export function groupsOf<T extends string>(
	entries: PickOptions<T>
): { label: string | null; options: PickOption<T>[] }[] {
	const groups: { label: string | null; options: PickOption<T>[] }[] = [];
	for (const entry of entries) {
		if (isGroup(entry)) {
			groups.push({ label: entry.label, options: [...entry.options] });
			continue;
		}
		const last = groups.at(-1);
		if (last && last.label === null) {
			last.options.push(entry);
		} else {
			groups.push({ label: null, options: [entry] });
		}
	}
	return groups;
}

/**
 * The menu treats an empty value as "nothing picked", but "" is a real option
 * here ("All currencies"), so it gets every value behind a mark.
 */
const MARK = "=";

function ValueText({ children }: { children: string }) {
	return <span className="truncate">{children}</span>;
}

export function OptionSelect<T extends string>({
	className,
	disabled,
	id: givenId,
	name,
	onValueChange,
	options,
	placeholder,
	required,
	value,
	...trigger
}: OptionSelectProps<T>) {
	const ownId = useId();
	const id = givenId ?? ownId;
	const phone = useIsMobile();
	const input = useRef<HTMLInputElement>(null);
	const groups = groupsOf(options);
	const picked = groups
		.flatMap((group) => group.options)
		.find((option) => option.value === value);
	const shown = picked?.label ?? placeholder ?? value;

	const pick = (next: T) => {
		if (next !== value) {
			onValueChange(next);
		}
		// Form checks listen for this to drop their "required" mark.
		input.current?.dispatchEvent(new Event("input", { bubbles: true }));
	};

	return (
		<div className="relative max-w-full" data-slot="option-select">
			{phone ? (
				<PhoneSelect
					{...trigger}
					className={className}
					disabled={disabled}
					empty={!picked}
					groups={groups}
					icon={signOf(picked)}
					id={id}
					onPick={pick}
					required={required}
					shown={shown}
					value={value}
				/>
			) : (
				<Select
					disabled={disabled}
					onValueChange={(next: string | null) => {
						if (next !== null) {
							pick(next.slice(MARK.length) as T);
						}
					}}
					value={picked ? MARK + value : null}
				>
					<SelectTrigger
						{...trigger}
						aria-required={required || undefined}
						className={cn("w-full", className)}
						id={id}
					>
						<SelectValue className="min-w-0">
							{signOf(picked)}
							<ValueText>{shown}</ValueText>
						</SelectValue>
					</SelectTrigger>
					<SelectContent
						align="start"
						alignItemWithTrigger={false}
						aria-label={trigger["aria-label"]}
						aria-labelledby={
							trigger["aria-labelledby"] ??
							(trigger["aria-label"] ? undefined : id)
						}
						className="max-h-[min(var(--available-height),22rem)] w-auto min-w-(--anchor-width) max-w-[min(var(--available-width),28rem)]"
					>
						{groups.map((group) => (
							<SelectGroup key={group.label ?? group.options[0]?.value}>
								{group.label === null ? null : (
									<SelectLabel>{group.label}</SelectLabel>
								)}
								{group.options.map((option) => (
									<SelectItem
										disabled={option.disabled}
										key={option.value}
										title={option.title ?? undefined}
										value={MARK + option.value}
									>
										{signOf(option)}
										<span className="self-center whitespace-normal">
											{option.label}
										</span>
										{option.note ? (
											<span className="self-center text-xs">{option.note}</span>
										) : null}
									</SelectItem>
								))}
							</SelectGroup>
						))}
					</SelectContent>
				</Select>
			)}
			{name || required ? (
				<input
					aria-hidden="true"
					className="pointer-events-none absolute bottom-0 left-1/2 size-px opacity-0"
					data-control-id={id}
					disabled={disabled}
					name={name}
					onChange={() => undefined}
					onFocus={() => document.getElementById(id)?.focus()}
					ref={input}
					required={required}
					tabIndex={-1}
					value={value}
				/>
			) : null}
		</div>
	);
}

/** What the page calls the control, for the drawer's title. */
function nameOf(button: HTMLButtonElement | null): string {
	return (
		button?.getAttribute("aria-label") ||
		button?.labels?.[0]?.textContent?.replace(/\s*\*\s*$/, "").trim() ||
		"Choose"
	);
}

const KEY_STEPS: Record<string, (at: number, count: number) => number> = {
	ArrowDown: (at, count) => Math.min(at + 1, count - 1),
	ArrowUp: (at) => Math.max(at - 1, 0),
	End: (_, count) => count - 1,
	Home: () => 0,
};

/** Arrows, Home, End and a first letter move through the drawer's options. */
function onListKey(event: KeyboardEvent<HTMLDivElement>) {
	const items = Array.from(
		event.currentTarget.querySelectorAll<HTMLElement>(
			"[role=option]:not(:disabled)"
		)
	);
	const at = items.indexOf(document.activeElement as HTMLElement);
	const step = KEY_STEPS[event.key];
	let next: HTMLElement | undefined;
	if (step) {
		next = items[step(at, items.length)];
	} else if (event.key.length === 1 && event.key !== " ") {
		const letter = event.key.toLowerCase();
		next = [...items.slice(at + 1), ...items.slice(0, at + 1)].find((item) =>
			item.textContent?.trim().toLowerCase().startsWith(letter)
		);
	}
	if (next) {
		event.preventDefault();
		next.focus();
	}
}

/** These open the closed list, as in the menu; Enter and Space press it. */
const OPEN_KEYS: ReadonlySet<string> = new Set(["ArrowDown", "ArrowUp"]);

function PhoneSelect<T extends string>({
	className,
	disabled,
	empty,
	groups,
	icon,
	id,
	onPick,
	required,
	shown,
	value,
	...trigger
}: TriggerProps & {
	empty: boolean;
	groups: ReturnType<typeof groupsOf<T>>;
	icon: ReactNode;
	id: string;
	onPick: (value: T) => void;
	required?: boolean;
	shown: string;
	value: T | "";
}) {
	const [open, setOpen] = useState(false);
	const [title, setTitle] = useState("");
	const button = useRef<HTMLButtonElement>(null);
	const list = useRef<HTMLDivElement>(null);
	const listId = `${id}-list`;

	const show = () => {
		setTitle(nameOf(button.current));
		setOpen(true);
	};

	/** The picked option, scrolled to the middle of the drawer. */
	const startAt = () => {
		const items = list.current;
		const item =
			items?.querySelector<HTMLElement>("[aria-selected=true]") ??
			items?.querySelector<HTMLElement>("[role=option]");
		const body = items?.closest<HTMLElement>("[data-sheet-body]");
		if (item && body) {
			const gap =
				item.getBoundingClientRect().top - body.getBoundingClientRect().top;
			body.scrollTop += gap - body.clientHeight / 2 + item.offsetHeight / 2;
		}
		return item ?? true;
	};

	return (
		<>
			<button
				{...trigger}
				aria-controls={open ? listId : undefined}
				aria-expanded={open}
				aria-haspopup="listbox"
				aria-required={required || undefined}
				className={cn(selectTriggerClass, "w-full", className)}
				data-placeholder={empty ? "" : undefined}
				data-size="default"
				data-slot="select-trigger"
				disabled={disabled}
				id={id}
				onClick={show}
				onKeyDown={(event) => {
					trigger.onKeyDown?.(event);
					if (!event.defaultPrevented && OPEN_KEYS.has(event.key)) {
						event.preventDefault();
						show();
					}
				}}
				ref={button}
				role="combobox"
				type="button"
			>
				<span className="min-w-0 flex-1 text-left" data-slot="select-value">
					{icon}
					<ValueText>{shown}</ValueText>
				</span>
				<ChevronDownIcon
					aria-hidden="true"
					className="pointer-events-none size-4 text-muted-foreground"
				/>
			</button>
			<BottomSheet
				className="max-h-fit"
				finalFocus={button}
				initialFocus={startAt}
				onOpenChange={setOpen}
				open={open}
				title={title}
			>
				<SheetBody className="flex-auto px-2 pt-2 pb-4">
					<div
						aria-label={title}
						id={listId}
						onKeyDown={onListKey}
						ref={list}
						role="listbox"
						tabIndex={-1}
					>
						{groups.map((group) => (
							// biome-ignore lint/a11y/useSemanticElements: a fieldset cannot sit in a listbox
							<div
								aria-label={group.label ?? undefined}
								key={group.label ?? group.options[0]?.value}
								role={group.label === null ? "presentation" : "group"}
							>
								{group.label === null ? null : (
									<p
										aria-hidden="true"
										className="px-3 pt-3 pb-1 text-muted-foreground text-xs"
									>
										{group.label}
									</p>
								)}
								{group.options.map((option) => (
									<button
										aria-selected={option.value === value}
										className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-[15px] outline-none focus-visible:bg-accent active:bg-accent disabled:opacity-50 aria-selected:font-semibold"
										disabled={option.disabled}
										key={option.value}
										onClick={() => {
											setOpen(false);
											onPick(option.value);
										}}
										role="option"
										tabIndex={option.value === value ? 0 : -1}
										type="button"
									>
										{signOf(option)}
										<span className="min-w-0 flex-1">
											{option.label}
											{option.note ? (
												<span className="block text-muted-foreground text-xs">
													{option.note}
												</span>
											) : null}
										</span>
										{option.value === value ? (
											<CheckIcon
												aria-hidden="true"
												className="size-5 shrink-0 text-primary"
											/>
										) : null}
									</button>
								))}
							</div>
						))}
					</div>
				</SheetBody>
			</BottomSheet>
		</>
	);
}
