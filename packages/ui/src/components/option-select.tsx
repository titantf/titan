"use client";

import { BottomSheet, SheetBody } from "@hype/ui/components/bottom-sheet";
import { type OptionMark, OptionSign } from "@hype/ui/components/option-row";
import { useIsMobile } from "@hype/ui/hooks/use-mobile";
import { controlName } from "@hype/ui/lib/control-name";
import { selectButtonClass } from "@hype/ui/lib/select-button-class";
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

import type { OptionSelectMenu } from "./option-select-menu";

/*
 * Pick one of a list: the site's own menu on a computer or tablet, a bottom
 * drawer on a phone. It takes the place of the browser's `<select>`, which
 * opens as a plain grey list (native-select-guard.test.ts in apps/web keeps
 * that one out). A `<Label htmlFor>` or an `aria-label` names it as usual, and
 * the drawer takes that name as its title.
 *
 * The menu's code (Base UI's Select) is a large part of a page's script and
 * most visits never open one, so the page starts with the button alone:
 * option-select-menu.tsx loads when the button is pointed at, focused or
 * pressed. The drawer is already here, and opens should the menu not load.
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

/** What the closed button gets, whichever list it opens. */
export interface PickButtonProps<T extends string> extends TriggerProps {
	/** The value is none of the options. */
	empty: boolean;
	/** The picked option, or the placeholder. */
	face: ReactNode;
	groups: ReturnType<typeof groupsOf<T>>;
	id: string;
	onPick: (value: T) => void;
	required?: boolean | undefined;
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

	const button: PickButtonProps<T> = {
		...trigger,
		className,
		disabled,
		empty: !picked,
		face: (
			<>
				{signOf(picked)}
				<span className="truncate">{shown}</span>
			</>
		),
		groups,
		id,
		onPick: pick,
		required,
		value,
	};

	return (
		<div className="relative max-w-full" data-slot="option-select">
			{phone ? <PickButton {...button} /> : <MenuButton {...button} />}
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

type Menu = typeof OptionSelectMenu;

const loadMenu = () => import("./option-select-menu");

const preloadMenu = () => {
	// The press asks again, and has the drawer when it fails.
	loadMenu().catch(() => undefined);
};

/** The button on a computer or tablet, and its menu from the first press on. */
function MenuButton<T extends string>(props: PickButtonProps<T>) {
	const [Loaded, setLoaded] = useState<Menu | null>(null);
	return Loaded ? (
		<Loaded {...props} />
	) : (
		<PickButton {...props} onMenu={(menu) => setLoaded(() => menu)} />
	);
}

/** These open the closed list, as in the menu; Enter and Space press it. */
const OPEN_KEYS: ReadonlySet<string> = new Set(["ArrowDown", "ArrowUp"]);

/** A first letter goes to its option in the menu, so it opens that too. */
const isLetter = (event: KeyboardEvent) =>
	event.key.length === 1 &&
	event.key !== " " &&
	!(event.altKey || event.ctrlKey || event.metaKey);

/** The closed button, with the drawer it opens on a phone. */
function PickButton<T extends string>({
	className,
	disabled,
	empty,
	face,
	groups,
	id,
	onMenu,
	onPick,
	required,
	value,
	...trigger
}: PickButtonProps<T> & {
	/** Set on a computer: a press loads the menu, and this puts it here. */
	onMenu?: (menu: Menu) => void;
}) {
	const [open, setOpen] = useState(false);
	const [waiting, setWaiting] = useState(false);
	const [title, setTitle] = useState("");
	const button = useRef<HTMLButtonElement>(null);
	const list = useRef<HTMLDivElement>(null);
	const listId = `${id}-list`;

	const show = () => {
		setTitle(controlName(button.current));
		setOpen(true);
	};

	const press = () => {
		if (!onMenu) {
			show();
			return;
		}
		if (waiting) {
			return;
		}
		setWaiting(true);
		loadMenu().then(
			(loaded) => {
				setWaiting(false);
				// Safari does not focus a pressed button but what is around it.
				// Focus anywhere else: the player went on, so nothing opens.
				if (document.activeElement?.contains(button.current)) {
					onMenu(loaded.OptionSelectMenu);
				}
			},
			() => {
				setWaiting(false);
				show();
			}
		);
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
				aria-busy={waiting || undefined}
				aria-controls={open ? listId : undefined}
				aria-expanded={open}
				aria-haspopup="listbox"
				aria-required={required || undefined}
				className={cn(selectButtonClass, "w-full", className)}
				data-placeholder={empty ? "" : undefined}
				data-size="default"
				data-slot="select-trigger"
				disabled={disabled}
				id={id}
				onClick={press}
				onFocus={(event) => {
					trigger.onFocus?.(event);
					if (onMenu) {
						preloadMenu();
					}
				}}
				onKeyDown={(event) => {
					trigger.onKeyDown?.(event);
					if (
						!event.defaultPrevented &&
						(OPEN_KEYS.has(event.key) || (onMenu && isLetter(event)))
					) {
						event.preventDefault();
						press();
					}
				}}
				onPointerEnter={(event) => {
					trigger.onPointerEnter?.(event);
					if (onMenu) {
						preloadMenu();
					}
				}}
				ref={button}
				role="combobox"
				type="button"
			>
				<span className="min-w-0 flex-1 text-left" data-slot="select-value">
					{face}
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
