"use client";

import {
	REBIRTH_PATH,
	type RebirthInput,
	type RebirthResult,
	type RebirthStatus,
} from "@hype/contracts/rebirth";
import { shareOf } from "@hype/contracts/steps";
import { Button } from "@hype/ui/components/button";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Route } from "next";
import Link from "next/link";
import { useState } from "react";

import { BadgeTrigger } from "@/components/badges/badge-trigger";
import { CurrencyAmount } from "@/components/core/currency-amount";
import { LevelNum, Num } from "@/components/core/num";
import { LevelBadge } from "@/components/progression/level-badge";
import { RebirthMark } from "@/components/rebirth/rebirth-mark";
import { CountStepper } from "@/components/steps/stepper";
import { useInvalidateMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import { errorMessage } from "@/lib/error-message";
import { toast } from "@/lib/toast";
import { PrestigePanel } from "./prestige-panel";
import { RebirthConfirm } from "./rebirth-confirm";
import { RebirthBadges, RebirthHistory, RebirthRules } from "./rebirth-parts";
import { RebirthPerksPanel } from "./rebirth-perks";

const QUERY_KEY = ["me", "rebirth"] as const;

/** The level people see, with the R mark and the lifetime level beside it. */
function YourLevel({ status }: { status: RebirthStatus }) {
	return (
		<div className="flex items-center gap-4">
			<BadgeTrigger className="inline-flex" request={{ family: "career" }}>
				<LevelBadge kind="career" level={status.level} size={72} />
			</BadgeTrigger>
			<div className="min-w-0 space-y-1.5">
				<p className="flex flex-wrap items-center gap-2 font-display font-extrabold text-3xl uppercase leading-none">
					{status.count > 0 ? (
						<BadgeTrigger
							className="inline-flex"
							request={{ family: "rebirth" }}
						>
							<RebirthMark count={status.count} size="lg" />
						</BadgeTrigger>
					) : null}
					<span>
						Level <LevelNum value={status.level} />
					</span>
				</p>
				<p className="text-muted-foreground text-sm">
					Lifetime level <LevelNum value={status.lifetimeLevel} /> ·{" "}
					<CurrencyAmount amount={status.lifetimeXp} currency="xp" />
				</p>
				<p className="font-semibold text-sm">{status.boost}x career XP now</p>
			</div>
		</div>
	);
}

/** How far the next rebirth is, or the most the XP pays for now. */
function NextRebirth({
	onOpen,
	status,
}: {
	onOpen: () => void;
	status: RebirthStatus;
}) {
	const { next, plan } = status;
	if (plan) {
		const steps = plan.to - status.count;
		return (
			<div className="space-y-3 rounded-xl bg-tint-strong p-4">
				<p className="text-sm">
					{steps === 1 ? (
						<>You can rebirth. You become </>
					) : (
						<>
							Your XP pays for{" "}
							<span className="font-semibold">{steps} rebirths</span>, and you
							choose how many. All of them make you{" "}
						</>
					)}
					<RebirthMark className="mx-0.5" count={plan.to} size="md" /> at level{" "}
					<span className="font-semibold">
						<LevelNum value={plan.levelAfter} />
					</span>{" "}
					with <span className="font-semibold">{plan.boost}x career XP</span>{" "}
					for good.
				</p>
				<Button
					className="w-full sm:w-auto"
					data-rebirth-open=""
					onClick={onOpen}
					size="lg"
				>
					Rebirth
				</Button>
			</div>
		);
	}
	return (
		<div className="space-y-2">
			<p className="flex items-baseline justify-between gap-3 text-sm">
				<span>
					Rebirth {next.number} needs level{" "}
					<span className="font-semibold">
						<LevelNum value={next.level} />
					</span>
				</span>
				<span className="shrink-0 text-muted-foreground text-xs tabular-nums">
					<CurrencyAmount amount={status.xp} currency="xp" /> /{" "}
					<Num value={next.xp} />
				</span>
			</p>
			<CountStepper
				label="XP towards the next rebirth"
				max={next.xp}
				value={status.xp}
			/>
			<p className="text-muted-foreground text-sm">
				It gives you {next.boost}x career XP
				{next.boost === status.boost ? ", as now," : " for good"} and a
				Legendary chest.
			</p>
		</div>
	);
}

/** The signed-in rebirth page: status, confirm, rules, badges and history. */
export function RebirthView({ initial }: { initial: RebirthStatus }) {
	const queryClient = useQueryClient();
	const invalidateMe = useInvalidateMe();
	const [open, setOpen] = useState(false);
	// The player as the window opened with, and the number they picked. A second
	// tap while it closes then asks for the same rebirths, not for more.
	const [asked, setAsked] = useState<{
		status: RebirthStatus;
		times: number;
	} | null>(null);
	const { data: status } = useQuery({
		initialData: initial,
		queryFn: () => api.get<RebirthStatus>(REBIRTH_PATH),
		queryKey: QUERY_KEY,
	});
	const confirm = useMutation({
		mutationFn: (input: RebirthInput) =>
			api.post<RebirthResult>(REBIRTH_PATH, input),
		onError: (error) => {
			toast.error(errorMessage(error, "Could not rebirth. Try again."));
			// The level or the count changed since this page was read.
			queryClient.invalidateQueries({ queryKey: QUERY_KEY });
		},
		onSettled: () => setOpen(false),
		onSuccess: ({ rebirth, status: after }) => {
			queryClient.setQueryData(QUERY_KEY, after);
			invalidateMe();
			queryClient.invalidateQueries({ queryKey: ["social", "profiles"] });
			// The new items window shows the chests at once, with Open (#2030).
			queryClient.invalidateQueries({ queryKey: ["inventory"] });
			toast.success(`You are R${rebirth.to} now`, {
				description: `${rebirth.boost}x career XP from here on. ${
					rebirth.chests === 1
						? "A Legendary chest is"
						: `${rebirth.chests} Legendary chests are`
				} in your inventory.`,
			});
		},
	});
	const openWindow = () => {
		setAsked({ status, times: 1 });
		setOpen(true);
	};
	return (
		<div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_24rem]">
			<div className="space-y-4">
				<section
					aria-label="Your level"
					className="space-y-5 rounded-2xl bg-card p-4 sm:p-5"
				>
					<YourLevel status={status} />
					<NextRebirth onOpen={openWindow} status={status} />
				</section>
				<RebirthRules
					// Never the whole way: the next one is still to be confirmed.
					have={
						status.count + Math.min(0.99, shareOf(status.xp, status.next.xp))
					}
				/>
				<RebirthPerksPanel count={status.count} />
				<PrestigePanel lifetimeLevel={status.lifetimeLevel} />
			</div>
			<div className="space-y-4">
				<RebirthBadges badges={status.badges} />
				<RebirthHistory rows={status.history} />
				<p className="px-1 text-muted-foreground text-sm">
					<Link
						className="font-semibold text-brand-text hover:underline"
						href={"/docs/progression/rebirth" as Route}
					>
						How rebirth works
					</Link>
				</p>
			</div>
			{asked ? (
				<RebirthConfirm
					onConfirm={() => {
						if (open && !confirm.isPending) {
							confirm.mutate({ count: asked.times, from: asked.status.count });
						}
					}}
					onOpenChange={(next) => {
						if (!confirm.isPending) {
							setOpen(next);
						}
					}}
					onTimes={(times) => setAsked({ ...asked, times })}
					open={open}
					pending={confirm.isPending}
					status={asked.status}
					times={asked.times}
				/>
			) : null}
		</div>
	);
}
