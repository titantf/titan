"use client";

import { Label } from "@hype/ui/components/label";
import { Switch } from "@hype/ui/components/switch";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useId, useTransition } from "react";

import { SimpleSelect } from "@/components/admin/simple-select";

/** A list of pages to pick from, kept in the address like the chips are. */
export function LinkSelect({
	className = "w-full sm:w-72",
	label,
	options,
	value,
}: {
	/** Its width. */
	className?: string;
	label: string;
	/** Each choice and its address. */
	options: { label: string; value: string }[];
	value: string;
}) {
	const router = useRouter();
	return (
		<SimpleSelect
			aria-label={label}
			className={className}
			onChange={(href) => {
				if (href !== value) {
					router.push(href as Route, { scroll: false });
				}
			}}
			options={options}
			value={value}
		/>
	);
}

/** A switch kept in the address too: `href` is the page with it the other way. */
export function LinkSwitch({
	checked,
	href,
	label,
}: {
	checked: boolean;
	href: string;
	label: string;
}) {
	const router = useRouter();
	const id = useId();
	const [loading, startLoading] = useTransition();
	return (
		<span className="flex min-h-9 items-center gap-2">
			<Switch
				// It moves at once, the runs follow.
				checked={loading ? !checked : checked}
				id={id}
				onCheckedChange={() =>
					startLoading(() => router.push(href as Route, { scroll: false }))
				}
			/>
			<Label htmlFor={id}>{label}</Label>
		</span>
	);
}
