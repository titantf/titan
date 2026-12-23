"use client";

import { Button } from "@hype/ui/components/button";
import { FieldError } from "@hype/ui/components/field";
import { Input } from "@hype/ui/components/input";
import { Spinner } from "@hype/ui/components/spinner";
import { cn } from "@hype/ui/lib/utils";
import { type RefObject, useState } from "react";

import { useFormErrors } from "@/hooks/use-form-errors";

import { CodeBoxes } from "./code-boxes";
import { CODE_LENGTH, isCompleteCode } from "./code-input";
import { formatRecoveryCode, isRecoveryCode } from "./recovery-codes";

/**
 * The six boxes with their label and one line under them: the hint, "checking"
 * or the error. The code is sent by itself when the sixth digit arrives;
 * Enter on fewer digits says how many are needed.
 */
export function AppCodeForm({
	id,
	value,
	onChange,
	onSubmit,
	pending,
	error,
	label = "6-digit code from your authenticator app",
	hint = "The app shows a new code every 30 seconds.",
	inputRef,
	autoFocus = true,
	align = "center",
	hideLabel = false,
}: {
	id: string;
	value: string;
	onChange: (value: string) => void;
	onSubmit: (code: string) => void;
	pending: boolean;
	/** The server's answer to the last code, if it was refused. */
	error: string | null;
	label?: string;
	hint?: string;
	inputRef?: RefObject<HTMLInputElement | null>;
	autoFocus?: boolean;
	/** "start": boxes and note on the left, for a step in a list. */
	align?: "center" | "start";
	/** The heading above already names the field (the label stays for screen readers). */
	hideLabel?: boolean;
}) {
	const [short, setShort] = useState(false);
	const start = align === "start";
	const message = short ? `Enter all ${CODE_LENGTH} digits.` : error;
	const shown = pending ? null : message;
	return (
		<form
			className="space-y-3"
			noValidate
			onSubmit={(e) => {
				e.preventDefault();
				if (isCompleteCode(value)) {
					onSubmit(value);
				} else {
					setShort(true);
				}
			}}
		>
			<label
				className={cn(
					"block font-medium text-sm",
					!start && "text-center",
					hideLabel && "sr-only"
				)}
				htmlFor={id}
			>
				{label}
			</label>
			<CodeBoxes
				autoFocus={autoFocus}
				className={start ? "mx-0" : undefined}
				describedBy={`${id}-note`}
				disabled={pending}
				id={id}
				inputRef={inputRef}
				invalid={Boolean(shown)}
				onChange={(next) => {
					setShort(false);
					onChange(next);
				}}
				onComplete={onSubmit}
				value={value}
			/>
			<div
				className={cn("min-h-10 text-sm", !start && "text-center")}
				id={`${id}-note`}
			>
				{pending ? (
					<p className="inline-flex items-center gap-2 text-muted-foreground">
						<Spinner aria-hidden="true" role="presentation" />
						Checking the code…
					</p>
				) : null}
				{shown ? <FieldError>{shown}</FieldError> : null}
				{pending || shown ? null : (
					<p className="text-muted-foreground">{hint}</p>
				)}
			</div>
		</form>
	);
}

/**
 * One code of ten letters and digits, a recovery code or the one by email: a
 * plain field that puts the dash in, and a button.
 */
export function RecoveryCodeForm({
	action = "Use this recovery code",
	hint = "Each recovery code works once. Capital or small letters both work.",
	id,
	initial = "",
	label = "One of your recovery codes",
	missing = "Enter one full recovery code: 10 letters and digits.",
	onSubmit,
	pending,
	error,
}: {
	/** The button. */
	action?: string;
	hint?: string;
	id: string;
	/** Filled in already, from the link in the email. */
	initial?: string;
	label?: string;
	/** Said when the code is not complete. */
	missing?: string;
	onSubmit: (code: string) => void;
	pending: boolean;
	error: string | null;
}) {
	const [value, setValue] = useState(initial);
	const buttonText = pending ? "Checking…" : action;
	const form = useFormErrors();
	const local = form.error(id);
	return (
		<form
			className="space-y-3"
			noValidate
			onSubmit={form.onSubmit(
				() => onSubmit(value),
				() => ({
					[id]: isRecoveryCode(value) ? null : missing,
				})
			)}
		>
			<label className="block font-medium text-sm" htmlFor={id}>
				{label}
			</label>
			<Input
				autoCapitalize="characters"
				autoComplete="off"
				autoCorrect="off"
				autoFocus
				className="h-12 text-center font-display font-extrabold text-xl uppercase tabular-nums tracking-widest placeholder:font-normal placeholder:text-base placeholder:tracking-normal md:text-xl"
				disabled={pending}
				id={id}
				onChange={(e) => {
					setValue(formatRecoveryCode(e.target.value));
					form.clear(id);
				}}
				placeholder="XXXXX-XXXXX"
				spellCheck={false}
				value={value}
				{...form.invalid(id)}
				{...(error && !local
					? { "aria-describedby": `${id}-server`, "aria-invalid": true }
					: {})}
			/>
			{local}
			{error && !local && !pending ? (
				<FieldError id={`${id}-server`}>{error}</FieldError>
			) : null}
			<p className="text-muted-foreground text-xs">{hint}</p>
			<Button className="w-full" disabled={pending} type="submit">
				{buttonText}
			</Button>
		</form>
	);
}
