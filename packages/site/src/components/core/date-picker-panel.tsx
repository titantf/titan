"use client";

import { Button } from "@hype/ui/components/button";
import { Calendar } from "@hype/ui/components/calendar";
import { SheetBody, SheetFooter } from "@hype/ui/components/sheet-parts";
import { cn } from "@hype/ui/lib/utils";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { type KeyboardEvent, type ReactNode, useState } from "react";

import {
	calendarDay,
	type DateKind,
	dateText,
	MONTH_NAMES,
	pickedDay,
} from "@/lib/date-text";

const two = (n: number) => String(n).padStart(2, "0");
const HOURS = Array.from({ length: 24 }, (_, hour) => two(hour));
const MINUTES = Array.from({ length: 12 }, (_, step) => two(step * 5));
const MONTHS = MONTH_NAMES.map((label, at) => ({ label, value: two(at + 1) }));
const sameLabel = (values: string[]) =>
	values.map((value) => ({ label: value, value }));
const HOUR_CHOICES = sameLabel(HOURS);
const MINUTE_CHOICES = sameLabel(MINUTES);

/** How far an arrow key goes in a grid of `columns`. */
const stepOf = (key: string, columns: number): number =>
	({
		ArrowDown: columns,
		ArrowLeft: -1,
		ArrowRight: 1,
		ArrowUp: -columns,
	})[key] ?? 0;

/** A small grid to pick one from; Tab stops at it once, arrow keys move in it. */
function Choices({
	columns,
	disabled,
	label,
	off,
	onPick,
	options,
	sheet,
	value,
}: {
	columns: 3 | 6;
	disabled?: boolean;
	label: string;
	/** Whether one of them is out of range. */
	off?: (value: string) => boolean;
	onPick: (value: string) => void;
	options: readonly { label: string; value: string }[];
	sheet: boolean;
	value: string;
}) {
	const free = options.filter((option) => !(disabled || off?.(option.value)));
	const stop = free.find((option) => option.value === value) ?? free[0];
	const move = (event: KeyboardEvent<HTMLButtonElement>) => {
		const step = stepOf(event.key, columns);
		const all = [
			...(event.currentTarget.parentElement?.querySelectorAll("button") ?? []),
		];
		const next = all[all.indexOf(event.currentTarget) + step];
		if (step !== 0 && next) {
			event.preventDefault();
			next.focus();
		}
	};
	return (
		<fieldset
			aria-label={label}
			className={cn(
				"grid min-w-0 gap-1",
				columns === 6 ? "grid-cols-6" : "grid-cols-3"
			)}
		>
			{options.map((option) => {
				const picked = option.value === value;
				return (
					<Button
						aria-pressed={picked}
						className={cn(
							"px-0 font-normal tabular-nums",
							sheet ? "h-10" : "h-8 min-w-8"
						)}
						disabled={disabled || off?.(option.value)}
						key={option.value}
						onClick={() => onPick(option.value)}
						onKeyDown={move}
						tabIndex={option === stop ? 0 : -1}
						type="button"
						variant={picked ? "default" : "ghost"}
					>
						{option.label}
					</Button>
				);
			})}
		</fieldset>
	);
}

/** Back, what is shown, and on: over the days of a month and the months of a year. */
function Steps({
	children,
	onStep,
	unit,
}: {
	children: ReactNode;
	onStep: (by: -1 | 1) => void;
	unit: "month" | "year";
}) {
	return (
		<div className="flex h-8 items-center justify-between">
			<Button
				aria-label={`Previous ${unit}`}
				onClick={() => onStep(-1)}
				size="icon-sm"
				type="button"
				variant="ghost"
			>
				<ChevronLeftIcon aria-hidden />
			</Button>
			{children}
			<Button
				aria-label={`Next ${unit}`}
				onClick={() => onStep(1)}
				size="icon-sm"
				type="button"
				variant="ghost"
			>
				<ChevronRightIcon aria-hidden />
			</Button>
		</div>
	);
}

interface PartProps {
	max?: string;
	min?: string;
	onPick: (value: string) => void;
	sheet: boolean;
	value: string;
}

/** The twelve months of a year; `value` is `YYYY-MM`. */
function MonthPicker({
	max,
	min,
	onPick,
	sheet,
	value,
	year: start,
}: PartProps & { year: number }) {
	const [year, setYear] = useState(start);
	const text = String(year).padStart(4, "0");
	return (
		<div className="grid min-w-56 gap-2">
			<Steps onStep={(by) => setYear(year + by)} unit="year">
				<span
					aria-live="polite"
					className="font-medium text-sm tabular-nums"
					role="status"
				>
					{year}
				</span>
			</Steps>
			<Choices
				columns={3}
				label={`Months of ${year}`}
				off={(month) =>
					Boolean(
						(min && `${text}-${month}` < min.slice(0, 7)) ||
							(max && `${text}-${month}` > max.slice(0, 7))
					)
				}
				onPick={(month) => onPick(`${text}-${month}`)}
				options={MONTHS}
				sheet={sheet}
				value={value.startsWith(text) ? value.slice(5, 7) : ""}
			/>
		</div>
	);
}

/** Where a calendar without a value opens: today, or the range's nearest end. */
function openingDay(min?: string, max?: string): Date {
	const today = pickedDay(new Date());
	if (min && today < min) {
		return calendarDay(min) ?? new Date();
	}
	return (max && today > max ? calendarDay(max) : undefined) ?? new Date();
}

const CALENDAR_PARTS = { month_caption: "hidden", root: "w-full" };

/** The days of a month; a press on its name shows the months of the year. */
function DayPart({ max, min, onPick, sheet, value }: PartProps) {
	const day = calendarDay(value);
	const [shown, setShown] = useState({
		month: day ?? openingDay(min, max),
		value,
	});
	const [months, setMonths] = useState(false);
	// A date typed in the drawer turns the calendar to its month.
	if (day && shown.value !== value) {
		setShown({ month: day, value });
	}
	const show = (month: Date) => setShown({ month, value });
	const first = calendarDay(min);
	const last = calendarDay(max);
	const name = dateText(pickedDay(shown.month).slice(0, 7), "month");
	if (months) {
		return (
			<MonthPicker
				max={max}
				min={min}
				onPick={(month) => {
					show(calendarDay(`${month}-01`) ?? shown.month);
					setMonths(false);
				}}
				sheet={sheet}
				value={pickedDay(shown.month).slice(0, 7)}
				year={shown.month.getFullYear()}
			/>
		);
	}
	return (
		<div className={cn("grid gap-1", sheet && "mx-auto w-full max-w-72")}>
			<Steps
				onStep={(by) =>
					show(
						new Date(shown.month.getFullYear(), shown.month.getMonth() + by, 1)
					)
				}
				unit="month"
			>
				<Button
					onClick={() => setMonths(true)}
					size="sm"
					title="Pick another month"
					type="button"
					variant="ghost"
				>
					{name}
				</Button>
			</Steps>
			<span aria-live="polite" className="sr-only" role="status">
				{name}
			</span>
			<Calendar
				className={cn(
					"bg-transparent p-0",
					sheet ? "[--cell-size:--spacing(10)]" : "[--cell-size:--spacing(8)]"
				)}
				classNames={CALENDAR_PARTS}
				disabled={[
					...(first ? [{ before: first }] : []),
					...(last ? [{ after: last }] : []),
				]}
				fixedWeeks
				hideNavigation
				mode="single"
				month={shown.month}
				onMonthChange={show}
				onSelect={(picked: Date) => onPick(pickedDay(picked))}
				required
				selected={day}
				weekStartsOn={1}
			/>
		</div>
	);
}

/** The hour and the minute; `value` is `HH:mm`, and typing takes any minute. */
function TimePart({
	disabled,
	onPick,
	sheet,
	value,
}: {
	disabled?: boolean;
	onPick: (value: string) => void;
	sheet: boolean;
	value: string;
}) {
	const hour = value.slice(0, 2);
	const minute = value.slice(3, 5);
	return (
		<div className="grid content-start gap-1.5">
			<p className="text-muted-foreground text-xs">Hour</p>
			<Choices
				columns={6}
				disabled={disabled}
				label="Hour"
				onPick={(next) => onPick(`${next}:${minute || "00"}`)}
				options={HOUR_CHOICES}
				sheet={sheet}
				value={hour}
			/>
			<p className="mt-1 text-muted-foreground text-xs">Minute</p>
			<Choices
				columns={6}
				disabled={disabled || !hour}
				label="Minute"
				onPick={(next) => onPick(`${hour}:${next}`)}
				options={MINUTE_CHOICES}
				sheet={sheet}
				value={minute}
			/>
		</div>
	);
}

/** What a kind of field is picked with. */
function Pickers({
	kind,
	last,
	max,
	min,
	onPick,
	sheet,
	value,
}: PartProps & {
	kind: DateKind;
	/** The pick that closes it. */
	last: (value: string) => void;
}) {
	const day = value.slice(0, 10);
	return (
		<>
			{kind === "month" ? (
				<MonthPicker
					key={value.slice(0, 4)}
					max={max}
					min={min}
					onPick={last}
					sheet={sheet}
					value={value}
					year={Number(value.slice(0, 4)) || openingDay().getFullYear()}
				/>
			) : null}
			{kind === "time" ? (
				<TimePart onPick={onPick} sheet={sheet} value={value} />
			) : null}
			{kind === "date" ? (
				<DayPart
					max={max}
					min={min}
					onPick={last}
					sheet={sheet}
					value={value}
				/>
			) : null}
			{kind === "datetime" ? (
				<div
					className={cn(
						"grid gap-4",
						sheet ? undefined : "grid-cols-[auto_auto]"
					)}
				>
					<DayPart
						max={max?.slice(0, 10)}
						min={min?.slice(0, 10)}
						onPick={(next) =>
							onPick(`${next}T${value.slice(11, 16) || "00:00"}`)
						}
						sheet={sheet}
						value={day}
					/>
					<TimePart
						disabled={day === ""}
						onPick={(next) => onPick(`${day}T${next}`)}
						sheet={sheet}
						value={value.slice(11, 16)}
					/>
				</div>
			) : null}
		</>
	);
}

/**
 * The inside of a DateField's popover or drawer (date-field.tsx). A day or a
 * month closes it; with a time it stays open until Done.
 */
export function DatePickerPanel({
	children,
	kind,
	max,
	min,
	onClose,
	onPick,
	optional,
	sheet,
	value,
}: PartProps & {
	/** Under the calendar, in the drawer: the box to type in. */
	children?: ReactNode;
	kind: DateKind;
	onClose: () => void;
	/** It may be empty, so it can be cleared. */
	optional: boolean;
}) {
	const last = (next: string) => {
		onPick(next);
		onClose();
	};
	const timed = kind === "datetime" || kind === "time";
	const clears = optional && value !== "";
	const pickers = (
		<Pickers
			kind={kind}
			last={last}
			max={max}
			min={min}
			onPick={onPick}
			sheet={sheet}
			value={value}
		/>
	);
	const buttons =
		timed || clears ? (
			<div className="flex items-center justify-end gap-2">
				{clears ? (
					<Button
						className={sheet ? "h-10 flex-1" : undefined}
						onClick={() => last("")}
						size="sm"
						type="button"
						variant="ghost"
					>
						Clear
					</Button>
				) : null}
				{timed ? (
					<Button
						className={sheet ? "h-10 flex-1" : undefined}
						onClick={onClose}
						size="sm"
						type="button"
					>
						Done
					</Button>
				) : null}
			</div>
		) : null;
	return sheet ? (
		<>
			<SheetBody className="px-4 pb-4">
				<div className="mx-auto grid max-w-sm gap-3">
					{pickers}
					{children}
				</div>
			</SheetBody>
			{buttons ? <SheetFooter>{buttons}</SheetFooter> : null}
		</>
	) : (
		<div className="grid gap-3">
			{pickers}
			{buttons}
		</div>
	);
}
