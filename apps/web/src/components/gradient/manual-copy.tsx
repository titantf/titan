"use client";

import { XIcon } from "lucide-react";
import { useEffect, useRef } from "react";

/** Something the browser would not let the page copy: the visitor copies it by hand. */
export interface ManualCopyText {
	readonly label: string;
	readonly text: string;
}

/**
 * The fallback when the Clipboard API is refused (permissions, an insecure
 * origin, an old browser): the text in a field, already selected, so one
 * Ctrl + C (Cmd + C) copies it, as the old page told visitors to do.
 */
export function ManualCopy({
	value,
	onClose,
}: {
	value: ManualCopyText;
	onClose: () => void;
}) {
	const field = useRef<HTMLInputElement>(null);
	useEffect(() => {
		field.current?.focus();
		field.current?.select();
	}, []);
	return (
		<div className="w-full max-w-xl rounded-xl bg-(--paper) p-3 text-left text-(--ink)">
			<div className="flex items-center justify-between gap-2">
				<label className="font-medium text-sm" htmlFor="gradient-manual-copy">
					Your browser blocked the clipboard. Press Ctrl + C (Cmd + C on a Mac)
					to copy the {value.label}.
				</label>
				<button
					aria-label="Close"
					className="grid size-8 shrink-0 place-items-center rounded-full outline-(--ink) hover:bg-(--ink) hover:text-(--paper) focus-visible:outline-2 focus-visible:outline-offset-2"
					onClick={onClose}
					type="button"
				>
					<XIcon aria-hidden className="size-4" />
				</button>
			</div>
			<input
				className="mt-2 w-full rounded-md border border-(--ink) bg-transparent px-3 py-2 text-sm tabular-nums outline-(--ink) focus-visible:outline-2 focus-visible:outline-offset-2"
				id="gradient-manual-copy"
				onFocus={(event) => event.currentTarget.select()}
				readOnly
				ref={field}
				value={value.text}
			/>
		</div>
	);
}
