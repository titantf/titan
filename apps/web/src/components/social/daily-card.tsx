"use client";

import { CheckIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";

import { useMe } from "@/hooks/use-me";

const COOLDOWN_MS = 86_400_000;

const TASKS = [
	{ key: "post", label: "Make a post", reward: "streak × 10 gems" },
	{ key: "comment", label: "Leave a comment", reward: "3 gems" },
	{ key: "like", label: "Like a post", reward: "1 gem" },
] as const;

/** Compact status of the activity daily tasks (rewards are paid automatically). */
export function DailyCard() {
	const me = useMe();
	const profile = me.data?.profile;
	if (!profile) {
		return null;
	}
	const daily = (profile.daily ?? {}) as Record<string, string | undefined>;
	const streak =
		typeof profile.activityStreak === "number" ? profile.activityStreak : 0;
	return (
		<section className="bg-muted/60 rounded-2xl p-4">
			<div className="mb-3 flex items-baseline justify-between gap-3">
				<h2 className="font-display text-[22px] leading-none font-extrabold uppercase">
					Daily tasks
				</h2>
				<span className="text-brand-text shrink-0 text-xs font-semibold">
					Streak day {Math.max(1, streak)} of 7
				</span>
			</div>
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
							<span className="text-muted-foreground flex items-center gap-1 text-xs">
								{done ? (
									<CheckIcon className="text-success size-4" />
								) : (
									t.reward
								)}
							</span>
						</li>
					);
				})}
			</ul>
			<Link
				className="text-brand-text mt-3 inline-block text-xs font-semibold hover:underline"
				href={"/dailies" as Route}
			>
				All daily tasks
			</Link>
		</section>
	);
}
