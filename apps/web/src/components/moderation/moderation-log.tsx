"use client";

import { cn } from "@hype/ui/lib/utils";
import {
	BanIcon,
	CheckIcon,
	LockIcon,
	MegaphoneIcon,
	PinIcon,
	RotateCcwIcon,
	Trash2Icon,
	VolumeXIcon,
} from "lucide-react";

import { RelativeTime } from "@/components/site/relative-time";

import { PersonAvatar } from "./moderation-bits";
import { KIND_LABEL } from "./moderation-logic";
import type { ModActionType, ModLogEntry } from "./types";

const ACTION: Record<
	ModActionType,
	{ icon: typeof CheckIcon; label: string; tone: string }
> = {
	ban: {
		icon: BanIcon,
		label: "banned",
		tone: "text-rose-600 dark:text-rose-300",
	},
	dismiss: {
		icon: CheckIcon,
		label: "kept",
		tone: "text-emerald-600 dark:text-emerald-300",
	},
	lock: {
		icon: LockIcon,
		label: "changed lock on",
		tone: "text-muted-foreground",
	},
	mute: {
		icon: VolumeXIcon,
		label: "muted",
		tone: "text-amber-600 dark:text-amber-300",
	},
	pin: {
		icon: PinIcon,
		label: "changed pin on",
		tone: "text-muted-foreground",
	},
	remove: {
		icon: Trash2Icon,
		label: "removed",
		tone: "text-rose-600 dark:text-rose-300",
	},
	restore: {
		icon: RotateCcwIcon,
		label: "restored",
		tone: "text-sky-600 dark:text-sky-300",
	},
	warn: {
		icon: MegaphoneIcon,
		label: "warned",
		tone: "text-amber-600 dark:text-amber-300",
	},
};

const VOWEL_START = /^[aeiou]/u;
const withArticle = (noun: string) =>
	`${VOWEL_START.test(noun) ? "an" : "a"} ${noun}`;

/** Every moderation action, newest first. */
export function ModerationLog({ entries }: { entries: ModLogEntry[] }) {
	if (entries.length === 0) {
		return (
			<p className="text-muted-foreground rounded-xl border px-4 py-12 text-center text-sm">
				No moderation actions yet.
			</p>
		);
	}
	return (
		<ol className="divide-y rounded-xl border">
			{entries.map((e) => {
				const a = ACTION[e.action];
				const Icon = a.icon;
				return (
					<li className="flex gap-3 px-4 py-3" key={e.id}>
						<span
							className={cn(
								"bg-muted mt-0.5 grid size-7 shrink-0 place-items-center rounded-full",
								a.tone
							)}
						>
							<Icon aria-hidden="true" className="size-3.5" />
						</span>
						<div className="min-w-0 flex-1 text-sm">
							<p className="leading-snug">
								<span className="inline-flex items-center gap-1.5 align-middle">
									<PersonAvatar className="size-5" person={e.actor} />
									<b>{e.actor.name}</b>
								</span>{" "}
								{a.label}{" "}
								{e.action === "warn" ||
								e.action === "mute" ||
								e.action === "ban" ? (
									<b>{e.target.label}</b>
								) : (
									<>
										{withArticle(KIND_LABEL[e.target.kind].toLowerCase())}:{" "}
										<span className="text-muted-foreground">
											{e.target.label}
										</span>
									</>
								)}
							</p>
							{e.detail ? (
								<p className="text-muted-foreground mt-0.5 text-xs">
									{e.detail}
								</p>
							) : null}
						</div>
						<RelativeTime
							className="text-muted-foreground shrink-0 text-xs"
							date={e.at}
							withTitle
						/>
					</li>
				);
			})}
		</ol>
	);
}
