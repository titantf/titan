"use client";

import { Input } from "@hype/ui/components/input";
import { PopoverSheet } from "@hype/ui/components/popover-sheet";
import { SheetBody } from "@hype/ui/components/sheet-parts";
import { Spinner } from "@hype/ui/components/spinner";
import { usePhone } from "@hype/ui/hooks/use-media-query";
import { cn } from "@hype/ui/lib/utils";
import { CalendarIcon, ClockIcon } from "lucide-react";
import { type ComponentProps, lazy, Suspense, useRef, useState } from "react";

import type { DateKind } from "@/lib/date-text";
import { isSubmitEnter } from "@/lib/keys";
import { toast } from "@/lib/toast";

import { AskedPart } from "./asked-part";
import { useDateText } from "./use-date-text";

const loadPanel = () => import("./date-picker-panel");
const DatePickerPanel = lazy(() =>
	loadPanel().then((m) => ({ default: m.DatePickerPanel }))
);
/** Early, on the way to the press; the press itself says when it fails. */
const preload = () => {
	loadPanel().catch(() => undefined);
};

const PICK: Record<DateKind, string> = {
	date: "Pick a date",
	datetime: "Pick a date and time",
	month: "Pick a month",
	time: "Pick a time",
};

/**
 * The one field for a date, a time, both or a month (#6992), in place of the
 * browser's own. Type it in any common way, or pick it: a calendar under the
 * field, and on a phone a drawer that a tap on the field opens. `value` and
 * `onChange` speak the strings of the browser's inputs (`YYYY-MM-DDTHH:mm`),
 * "" while empty or half typed; the time zone stays the form's own. Without
 * `value` it keeps its own, for a form that reads `name`.
 */
export function DateField({
	"aria-describedby": describedBy,
	"aria-invalid": invalid,
	className,
	disabled,
	id,
	inputClassName,
	kind,
	max,
	min,
	name,
	onBlur,
	onChange,
	required,
	value: given,
	...input
}: Omit<
	ComponentProps<"input">,
	"defaultValue" | "max" | "min" | "onChange" | "ref" | "type" | "value"
> & {
	/** Of the whole field: its width. */
	className?: string;
	/** Of the text box: its height. */
	inputClassName?: string;
	kind: DateKind;
	/** The last value that is fine, in the form of `value`. */
	max?: string;
	min?: string;
	onChange?: (value: string) => void;
	value?: string;
}) {
	const phone = usePhone();
	const [own, setOwn] = useState("");
	const [open, setOpen] = useState(false);
	const [missed, setMissed] = useState(0);
	const box = useRef<HTMLInputElement>(null);
	// Without its calendar a phone types here like any other device.
	const drawer = phone && missed === 0;
	const value = given ?? own;
	const change = (next: string) => {
		setOwn(next);
		onChange?.(next);
	};
	const text = useDateText({ box, kind, max, min, onChange: change, value });
	const Icon = kind === "time" ? ClockIcon : CalendarIcon;
	const problemId = id && text.problem ? `${id}-date-problem` : undefined;
	const onMissing = () => {
		setOpen(false);
		setMissed((times) => times + 1);
		toast.error("The calendar did not load.", {
			description: "You can still type the date.",
			id: "calendar-did-not-load",
		});
	};
	return (
		<div className={cn("w-full min-w-0", className)}>
			<div className="relative">
				<Input
					{...input}
					{...text.props}
					aria-describedby={
						[describedBy, problemId].filter(Boolean).join(" ") || undefined
					}
					aria-invalid={text.problem ? true : invalid}
					autoComplete="off"
					className={cn("pr-9 tabular-nums", inputClassName)}
					disabled={disabled}
					id={id}
					// A phone shows the drawer, not the keyboard; its own text box is
					// inside. A keyboard on a tablet or a case still types here.
					inputMode={drawer ? "none" : undefined}
					onBlur={(event) => {
						text.props.onBlur();
						onBlur?.(event);
					}}
					onClick={drawer ? () => setOpen(true) : undefined}
					onFocus={preload}
					placeholder={PICK[kind]}
					ref={box}
					required={required}
				/>
				<PopoverSheet
					align="start"
					anchor={box}
					className="w-auto p-3"
					fit
					onOpenChange={setOpen}
					open={open}
					title={PICK[kind]}
					trigger={
						<button
							aria-label={PICK[kind]}
							className="absolute inset-y-0 right-0 grid w-9 place-items-center rounded-r-lg text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50"
							disabled={disabled}
							onPointerEnter={preload}
							type="button"
						>
							<Icon aria-hidden className="size-4" />
						</button>
					}
				>
					{(sheet) => {
						const waiting = (
							<div className="grid h-64 min-w-56 place-items-center">
								<Spinner />
							</div>
						);
						return (
							<AskedPart key={missed} onMissing={onMissing}>
								<Suspense
									fallback={sheet ? <SheetBody>{waiting}</SheetBody> : waiting}
								>
									<DatePickerPanel
										kind={kind}
										max={max}
										min={min}
										onClose={() => setOpen(false)}
										onPick={text.pick}
										optional={!required}
										sheet={sheet}
										value={value}
									>
										{sheet ? (
											<SheetText
												kind={kind}
												max={max}
												min={min}
												onChange={change}
												value={value}
											/>
										) : null}
									</DatePickerPanel>
								</Suspense>
							</AskedPart>
						);
					}}
				</PopoverSheet>
			</div>
			{text.problem ? (
				<span
					className="mt-1 block text-destructive text-xs"
					id={problemId}
					role="alert"
				>
					{text.problem}
				</span>
			) : null}
			{name ? <input name={name} type="hidden" value={value} /> : null}
		</div>
	);
}

/** The text box in the drawer of a phone: there a date is typed too. */
function SheetText({
	kind,
	max,
	min,
	onChange,
	value,
}: {
	kind: DateKind;
	max?: string;
	min?: string;
	onChange: (value: string) => void;
	value: string;
}) {
	const box = useRef<HTMLInputElement>(null);
	const { problem, props } = useDateText({
		box,
		kind,
		max,
		min,
		onChange,
		value,
	});
	return (
		<div>
			<Input
				{...props}
				aria-invalid={problem ? true : undefined}
				aria-label="Or type it"
				autoComplete="off"
				className="h-10 text-center tabular-nums"
				enterKeyHint="done"
				onKeyDown={(event) => {
					props.onKeyDown(event);
					if (isSubmitEnter(event)) {
						event.currentTarget.blur();
					}
				}}
				placeholder="Or type it"
				ref={box}
			/>
			{problem ? (
				<p className="mt-1 text-center text-destructive text-xs" role="alert">
					{problem}
				</p>
			) : null}
		</div>
	);
}
