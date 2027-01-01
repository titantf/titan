"use client";

import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { CheckIcon, StarIcon, XIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useSharedChoice } from "@/components/workshop/shared-choice";
import { toast } from "@/lib/toast";

import type { EventItem, RsvpResponse } from "./types";
import { eventAnswerKey, useEventAnswer } from "./use-event-answer";
import { REMINDER_NOTE, RSVP_LABELS } from "./utils";

const ANSWERED: Record<
	RsvpResponse,
	{ icon: typeof CheckIcon; note: string; title: string; tone: string }
> = {
	maybe: {
		icon: StarIcon,
		note: REMINDER_NOTE,
		title: "You're interested",
		tone: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
	},
	no: {
		icon: XIcon,
		note: "Changed your mind? Register below.",
		title: "You can't go",
		tone: "bg-muted text-muted-foreground",
	},
	yes: {
		icon: CheckIcon,
		note: REMINDER_NOTE,
		title: "You're going",
		tone: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
	},
};

/**
 * The reminder goes out 30 minutes before the start, so a live event has none
 * (#4452) and one that starts sooner than that says so (#6443).
 */
function noteOf(answer: RsvpResponse, live: boolean, soon: boolean): string {
	if (answer === "no" || !(live || soon)) {
		return ANSWERED[answer].note;
	}
	return live ? "It is on now." : "It starts in less than 30 minutes.";
}

const ORDER: RsvpResponse[] = ["yes", "maybe", "no"];

/**
 * Registration on an event page: one big Register button, Interested and
 * Can't go beside it, and once answered what the answer is with the others
 * to switch to (or Cancel). Signed out, the button signs in first.
 */
export function RsvpButtons({
	counts,
	eventId,
	initial,
	live,
	signedIn,
	soon,
}: {
	/** With the answer, what tells a new read of the page from an old one. */
	counts: EventItem["counts"];
	eventId: string;
	initial: RsvpResponse | null;
	/** The event has started. */
	live: boolean;
	signedIn: boolean;
	/** The event starts in less than 30 minutes (`startsSoon`). */
	soon: boolean;
}) {
	const router = useRouter();
	const [saved] = useSharedChoice<RsvpResponse | null>({
		initial,
		mark: `${initial}:${counts.yes}:${counts.maybe}:${counts.no}`,
		queryKey: eventAnswerKey(eventId),
	});
	// The lists of events the viewer goes back to change with it.
	const mutation = useEventAnswer(eventId, (response) => {
		toast.success(response ? RSVP_LABELS[response] : "Response removed");
		router.refresh();
	});
	const busy = mutation.isPending;
	// The answer shows on the tap, and goes back when it fails (#1533).
	const current = mutation.isPending ? mutation.variables : saved;

	if (!signedIn) {
		return (
			<Button
				className="h-11 w-full text-base"
				nativeButton={false}
				render={
					<Link
						href={
							`/login?callbackURL=${encodeURIComponent(`/events/${eventId}`)}` as Route
						}
					/>
				}
				variant="plus"
			>
				Sign in to register
			</Button>
		);
	}

	if (!current) {
		return (
			<div className="space-y-2">
				<Button
					busy={busy}
					className="h-11 w-full text-base"
					onClick={() => mutation.mutate("yes")}
					variant="plus"
				>
					<CheckIcon /> Register
				</Button>
				<div className="grid grid-cols-2 gap-2">
					{(["maybe", "no"] as const).map((value) => (
						<Button
							busy={busy}
							key={value}
							onClick={() => mutation.mutate(value)}
							size="sm"
							variant="secondary"
						>
							{RSVP_LABELS[value]}
						</Button>
					))}
				</div>
			</div>
		);
	}

	const answer = ANSWERED[current];
	const Icon = answer.icon;
	return (
		<div className="space-y-3">
			<div className="flex items-center gap-3">
				<span
					className={cn(
						"flex size-10 shrink-0 items-center justify-center rounded-full",
						answer.tone
					)}
				>
					<Icon className="size-5" />
				</span>
				<div className="min-w-0">
					<p className="font-semibold leading-tight">{answer.title}</p>
					<p className="text-muted-foreground text-xs" suppressHydrationWarning>
						{noteOf(current, live, soon)}
					</p>
				</div>
			</div>
			<div className="flex flex-wrap gap-2">
				{ORDER.filter((v) => v !== current).map((value) => (
					<Button
						busy={busy}
						key={value}
						onClick={() => mutation.mutate(value)}
						size="sm"
						variant={value === "yes" ? "plus" : "secondary"}
					>
						{value === "yes" ? "Register" : RSVP_LABELS[value]}
					</Button>
				))}
				<Button
					busy={busy}
					onClick={() => mutation.mutate(null)}
					size="sm"
					variant="ghost"
				>
					Cancel
				</Button>
			</div>
		</div>
	);
}
