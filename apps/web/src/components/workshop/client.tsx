"use client";

import { Button } from "@hype/ui/components/button";
import { PlainInput } from "@hype/ui/components/plain-input";
import dynamic from "next/dynamic";
import { useState } from "react";
import {
	preloadChunk,
	type TriggerElement,
	useLazyDialogState,
	useLazyDialogTrigger,
} from "@/components/core/lazy-dialog";
import { ApiError } from "@/lib/api-client";
import { isTagEnd } from "@/lib/keys";
import { fieldProblem } from "./field-words";
import type { ReasonDialogText } from "./reason-dialog-view";
import { cutTags, TAGS_MAX, withTags } from "./tags";

/** Human message for a failed API call. */
export function errorMessage(error: unknown): string {
	if (error instanceof ApiError) {
		if (error.code === "VALIDATION_ERROR") {
			const fields = (
				error.details as { fieldErrors?: Record<string, string[]> } | undefined
			)?.fieldErrors;
			const first = fields ? Object.entries(fields)[0] : undefined;
			if (first) {
				return fieldProblem(first[0], first[1]?.[0]);
			}
		}
		return error.message;
	}
	return "Something went wrong";
}

const loadReasonView = () => import("./reason-dialog-view");

/* The dialog's code loads on first open (components/core/lazy-dialog.tsx). */
const ReasonDialogView = dynamic(
	() => loadReasonView().then((m) => m.ReasonDialogView),
	{ ssr: false }
);

/** Confirmation dialog that asks for a reason (close / delete). */
export function ReasonDialog({
	trigger,
	onConfirm,
	...text
}: ReasonDialogText & {
	trigger: TriggerElement;
	onConfirm: (reason: string) => void;
}) {
	const { isOpen, mounted, setOpen } = useLazyDialogState();
	const opener = useLazyDialogTrigger({
		isOpen,
		onOpen: () => setOpen(true),
		preload: preloadChunk(loadReasonView),
		trigger,
	});
	return (
		<>
			{opener.node}
			{mounted ? (
				<ReasonDialogView
					{...text}
					finalFocus={opener.ref}
					onConfirm={onConfirm}
					open={isOpen}
					setOpen={setOpen}
				/>
			) : null}
		</>
	);
}

/** Editable list of strings (options, tags, …). */
export function StringListInput({
	values,
	onChange,
	placeholder,
	addLabel = "Add more",
	disabled,
	maxLength,
	min = 0,
}: {
	values: string[];
	onChange: (values: string[]) => void;
	placeholder?: (index: number) => string;
	addLabel?: string;
	disabled?: boolean;
	/** The most characters of one string. */
	maxLength?: number;
	min?: number;
}) {
	return (
		<div className="space-y-2">
			{values.map((value, index) => (
				// biome-ignore lint/suspicious/noArrayIndexKey: rows are positional and have no identity
				<div className="flex gap-2" key={index}>
					<PlainInput
						aria-label={placeholder?.(index) || `Option ${index + 1}`}
						className="h-8 w-full rounded-lg border border-transparent bg-input px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring disabled:opacity-50 dark:bg-input/30"
						disabled={disabled}
						maxLength={maxLength}
						onChange={(e) =>
							onChange(values.map((v, i) => (i === index ? e.target.value : v)))
						}
						placeholder={placeholder?.(index)}
						value={value}
					/>
					<Button
						aria-label="Remove"
						disabled={disabled || values.length <= min}
						onClick={() => onChange(values.filter((_, i) => i !== index))}
						size="icon"
						type="button"
						variant="ghost"
					>
						×
					</Button>
				</div>
			))}
			<Button
				disabled={disabled}
				onClick={() => onChange([...values, ""])}
				size="sm"
				type="button"
				variant="outline"
			>
				{addLabel}
			</Button>
		</div>
	);
}

/** Comma/enter separated tag editor. */
export function TagsInput({
	id,
	value,
	onChange,
}: {
	id?: string;
	value: string[];
	onChange: (tags: string[]) => void;
}) {
	const [draft, setDraft] = useState("");
	const full = value.length >= TAGS_MAX;
	const commit = () => {
		// Text that has no room stays in the field.
		if (full) {
			return;
		}
		const tags = withTags(value, draft);
		if (tags.length > value.length) {
			onChange(tags);
		}
		setDraft("");
	};
	const field = (
		<div className="flex min-h-8 flex-wrap items-center gap-1 rounded-lg border border-transparent bg-input px-1.5 py-1">
			{value.map((tag) => (
				<button
					className="pointer-coarse:min-h-[44px] rounded-md bg-secondary px-1.5 wrap-anywhere pointer-coarse:px-3 py-0.5 text-xs hover:line-through"
					key={tag}
					onClick={() => onChange(value.filter((t) => t !== tag))}
					type="button"
				>
					{tag} ×
				</button>
			))}
			<PlainInput
				aria-label="Add tag"
				className="h-6 pointer-coarse:h-[36px] min-w-24 flex-1 bg-transparent px-1 text-sm outline-none"
				id={id}
				onBlur={commit}
				onChange={(e) => setDraft(cutTags(e.target.value))}
				onKeyDown={(e) => {
					if (isTagEnd(e)) {
						e.preventDefault();
						commit();
					} else if (e.key === "Backspace" && !draft && value.length) {
						onChange(value.slice(0, -1));
					}
				}}
				placeholder={value.length ? "" : "Add tags…"}
				value={draft}
			/>
		</div>
	);
	return (
		<div className="grid gap-2">
			{field}
			{full ? (
				<p className="text-muted-foreground text-xs" role="status">
					You can add up to {TAGS_MAX}.
				</p>
			) : null}
		</div>
	);
}
