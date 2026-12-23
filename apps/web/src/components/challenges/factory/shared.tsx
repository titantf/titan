"use client";

import { Label } from "@hype/ui/components/label";
import type { ReactNode } from "react";

import type { PickedReward } from "./reward-items";

export const OPTIONS_KEY = ["challenges", "factory"] as const;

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
		<section className="min-w-0 space-y-4 rounded-xl bg-card p-4">
			<div>
				<h2 className="font-semibold">{title}</h2>
				<p className="text-muted-foreground text-sm">{description}</p>
			</div>
			{children}
		</section>
	);
}
