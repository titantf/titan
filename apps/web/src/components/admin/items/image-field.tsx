"use client";

// THE one place the editor asks for an item's picture.
//
// Today it is an address field (a path under /assets or a full https
// address) with a live check that the picture loads. No file is uploaded
// from here and nothing is written to a bucket.
//
// SWAP POINT: when the pending-approval upload exists (upload to the
// `titan-media-pending` bucket, staff approval, then the copy to
// `titan-media`), replace the body of `ImageField` with that picker. The
// editor only knows `value` (what is stored in StoreItem.image) and
// `onChange`, so nothing else has to change.
import { Input } from "@hype/ui/components/input";
import { CircleAlertIcon, CircleCheckIcon, LoaderIcon } from "lucide-react";
import { useEffect, useState } from "react";

import { generatedArtKind } from "@/components/items/generated-art";
import { itemImageUrl } from "@/lib/items";

type Check = "empty" | "drawn" | "loading" | "ok" | "failed";

/** Whether the picture behind `value` loads, checked as staff type. */
export function useImageCheck(value: string): Check {
	const [check, setCheck] = useState<Check>("empty");
	useEffect(() => {
		const image = value.trim();
		if (!image) {
			setCheck("empty");
			return;
		}
		if (generatedArtKind(image)) {
			// One of the shared pictures: the site draws the art itself.
			setCheck("drawn");
			return;
		}
		setCheck("loading");
		const probe = new Image();
		let current = true;
		probe.onload = () => {
			if (current) {
				setCheck("ok");
			}
		};
		probe.onerror = () => {
			if (current) {
				setCheck("failed");
			}
		};
		const timer = window.setTimeout(() => {
			probe.src = itemImageUrl(image);
		}, 400);
		return () => {
			current = false;
			window.clearTimeout(timer);
		};
	}, [value]);
	return check;
}

const NOTE: Record<Check, string> = {
	drawn:
		"This is one of the shared pictures: the site draws the art from the item's name and colour.",
	empty: "No picture: players see the placeholder.",
	failed: "This picture does not load. Check the address.",
	loading: "Checking the picture.",
	ok: "The picture loads.",
};

export function ImageField({
	id,
	value,
	onChange,
	disabled,
	maxLength,
}: {
	id: string;
	value: string;
	onChange: (value: string) => void;
	disabled?: boolean;
	maxLength: number;
}) {
	const check = useImageCheck(value);
	return (
		<div className="space-y-1.5">
			<Input
				aria-describedby={`${id}-check`}
				aria-invalid={check === "failed" ? true : undefined}
				autoComplete="off"
				disabled={disabled}
				id={id}
				maxLength={maxLength}
				onChange={(e) => onChange(e.target.value)}
				placeholder="images/items/my_item.png"
				spellCheck={false}
				value={value}
			/>
			<p
				aria-live="polite"
				className={
					check === "failed"
						? "flex items-center gap-1.5 text-destructive text-sm"
						: "flex items-center gap-1.5 text-muted-foreground text-sm"
				}
				id={`${id}-check`}
				role="status"
			>
				{check === "failed" ? (
					<CircleAlertIcon aria-hidden className="size-4 shrink-0" />
				) : null}
				{check === "ok" ? (
					<CircleCheckIcon
						aria-hidden
						className="size-4 shrink-0 text-success"
					/>
				) : null}
				{check === "loading" ? (
					<LoaderIcon aria-hidden className="size-4 shrink-0 animate-spin" />
				) : null}
				{NOTE[check]}
			</p>
		</div>
	);
}
