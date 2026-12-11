"use client";

import { formatSerial, parseSerial } from "@hype/contracts/item-history-limits";
import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { Label } from "@hype/ui/components/label";
import { cn } from "@hype/ui/lib/utils";
import { SearchIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";

import { useFormErrors } from "@/hooks/use-form-errors";

import { itemHref } from "./item-href";

/**
 * "Look up a serial": type the number on an item (`#12,045` or `12045`) and
 * open its history. A value that cannot be a serial is explained under the
 * field; whether the serial exists is answered by the page it opens.
 */
export function SerialLookup({
	className,
	example = 12_045,
}: {
	className?: string;
	/** A serial to show as the placeholder (the page's own, for instance). */
	example?: number;
}) {
	const router = useRouter();
	const form = useFormErrors();
	const id = `${useId()}-serial`;
	const [value, setValue] = useState("");

	return (
		<form
			className={cn("w-full max-w-sm space-y-1.5", className)}
			noValidate
			onSubmit={form.onSubmit(
				() => {
					const serial = parseSerial(value);
					if (serial !== null) {
						router.push(itemHref(serial));
					}
				},
				() => ({
					[id]:
						parseSerial(value) === null &&
						"Type the serial as a number, like #12,045.",
				})
			)}
		>
			<Label htmlFor={id}>Look up a serial</Label>
			<div className="flex gap-2">
				<Input
					autoComplete="off"
					id={id}
					inputMode="numeric"
					onChange={(e) => {
						setValue(e.target.value);
						form.clear(id);
					}}
					placeholder={formatSerial(example)}
					value={value}
					{...form.invalid(id)}
				/>
				<Button type="submit">
					<SearchIcon data-icon="inline-start" />
					Open
				</Button>
			</div>
			{form.error(id)}
		</form>
	);
}
