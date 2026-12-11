"use client";

import { Label } from "@hype/ui/components/label";
import type { ReactNode } from "react";

import { fromUtcInputValue } from "@/lib/utc";

import type { PickedReward } from "./reward-picker";

export const OPTIONS_KEY = ["challenges", "factory"] as const;
export const SELECT_CLASS =
	"h-8 w-full rounded-lg border border-transparent bg-input px-2.5 text-sm";

/** A `datetime-local` value entered on the UTC clock, as an ISO instant (null when empty). */
export const toIso = (utc: string) => (utc ? fromUtcInputValue(utc) : null);
export const toRewards = (rewards: PickedReward[]) =>
	rewards.map((r) => ({ itemId: r.item.id, quantity: r.quantity }));

export function Field({
	label,
	hint,
	children,
	htmlFor,
}: {
	children: ReactNode;
	hint?: string;
	htmlFor?: string;
	label: string;
}) {
	return (
		<div className="space-y-1.5">
			<Label htmlFor={htmlFor}>{label}</Label>
			{children}
			{hint ? <p className="text-muted-foreground text-xs">{hint}</p> : null}
		</div>
	);
}

export function Panel({
	title,
	description,
	children,
}: {
	children: ReactNode;
	description: string;
	title: string;
}) {
	return (
		<section className="bg-card min-w-0 space-y-4 rounded-xl border p-4">
			<div>
				<h2 className="font-semibold">{title}</h2>
				<p className="text-muted-foreground text-sm">{description}</p>
			</div>
			{children}
		</section>
	);
}
