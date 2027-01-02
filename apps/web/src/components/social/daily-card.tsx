"use client";

import { CheckIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

import { CurrencyAmount } from "@/components/core/currency-amount";
import { CountStepper } from "@/components/steps/stepper";
import { useMe } from "@/hooks/use-me";

const COOLDOWN_MS = 86_400_000;

const TASKS: readonly { key: string; label: string; reward: ReactNode }[] = [
	{
		key: "post",
		label: "Make a post",
		reward: (
			<>
				streak × <CurrencyAmount amount={10} currency="gems" />
			</>
		),
	},
	{
		key: "comment",
		label: "Leave a comment",
		reward: <CurrencyAmount amount={3} currency="gems" />,
	},
	{
		key: "like",
		label: "Like a post",
		reward: <CurrencyAmount amount={1} currency="gems" />,
	},
];

/** Compact status of the activity daily tasks (rewards are paid automatically). */
export function DailyCard() {
	const me = useMe();
	const profile = me.data?.profile;
	if (!profile) {
		return null;
	}
	const daily = (profile.daily ?? {}) as Record<string, string | undefined>;
	const day = Math.max(
		1,
		typeof profile.activityStreak === "number" ? profile.activityStreak : 1
	);
	return (
		<section className="rounded-2xl bg-muted/60 p-4">
			<div className="mb-2 flex items-baseline justify-between gap-3">
				<h2 className="font-display font-extrabold text-[22px] uppercase leading-none">
					Daily tasks
				</h2>
				<span className="shrink-0 font-semibold text-brand-text text-xs">
					Streak day {day} of 7
				</span>
			</div>
			<CountStepper className="mb-3" max={7} value={day - 1} />
			<ul className="space-y-2 text-sm">
				{TASKS.map((t) => {
					const last = daily[t.key];
					const done = last
						? Date.now() - new Date(last).getTime() < COOLDOWN_MS
						: false;
					return (
						<li className="flex items-center justify-between gap-2" key={t.key}>
							<span
								className={
									done ? "text-muted-foreground line-through" : undefined
								}
							>
								{t.label}
							</span>
							<span className="flex items-center gap-1 text-muted-foreground text-xs">
								{done ? (
									<CheckIcon className="size-4 text-success" />
								) : (
									t.reward
								)}
							</span>
						</li>
					);
				})}
			</ul>
			<Link
				className="mt-3 inline-block font-semibold text-brand-text text-xs hover:underline"
				href={"/dailies" as Route}
			>
				All daily tasks
			</Link>
		</section>
	);
}
