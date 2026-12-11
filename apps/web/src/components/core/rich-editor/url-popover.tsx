"use client";

import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import {
	Popover,
	PopoverContent,
	PopoverTrigger,
} from "@hype/ui/components/popover";
import type { ReactElement, ReactNode } from "react";
import { useId, useState } from "react";

const HAS_SCHEME_RE = /^[a-z][a-z0-9+.-]*:/iu;
const SITE_PATH_RE = /^\//u;

/** `example.com/x` is meant as `https://example.com/x`. */
const withScheme = (url: string) =>
	HAS_SCHEME_RE.test(url) || SITE_PATH_RE.test(url) ? url : `https://${url}`;

/**
 * A toolbar button that asks for an address before it acts: the link and
 * picture tools of the composers.
 */
export function UrlPopover({
	label,
	action,
	placeholder = "https://",
	trigger,
	children,
	onPick,
	onOpenChange,
}: {
	/** Names the field, such as "Link address". */
	label: string;
	/** The button that adds it, such as "Add link". */
	action: string;
	placeholder?: string;
	/** The toolbar button, without its icon. */
	trigger: ReactElement;
	/** The icon. */
	children: ReactNode;
	onPick: (url: string) => void;
	onOpenChange?: (open: boolean) => void;
}) {
	const [open, setOpen] = useState(false);
	const [url, setUrl] = useState("");
	const fieldId = useId();
	const change = (next: boolean) => {
		setOpen(next);
		onOpenChange?.(next);
		if (!next) {
			setUrl("");
		}
	};
	const trimmed = url.trim();
	return (
		<Popover onOpenChange={change} open={open}>
			<PopoverTrigger render={trigger}>{children}</PopoverTrigger>
			<PopoverContent align="start" className="w-72 p-2">
				<form
					className="flex items-center gap-1.5"
					onSubmit={(event) => {
						event.preventDefault();
						// A form inside the composer's form: only this one submits.
						event.stopPropagation();
						if (!trimmed) {
							return;
						}
						change(false);
						onPick(withScheme(trimmed));
					}}
				>
					<label className="sr-only" htmlFor={fieldId}>
						{label}
					</label>
					<Input
						autoFocus
						className="h-8"
						id={fieldId}
						inputMode="url"
						onChange={(event) => setUrl(event.target.value)}
						placeholder={placeholder}
						value={url}
					/>
					<Button disabled={!trimmed} size="sm" type="submit">
						{action}
					</Button>
				</form>
			</PopoverContent>
		</Popover>
	);
}
