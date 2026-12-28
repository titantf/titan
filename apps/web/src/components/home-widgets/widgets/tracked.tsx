"use client";

import type { ContractsHub, HubContract } from "@hype/contracts/contracts-hub";
import { TargetIcon } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import type { ReactNode } from "react";

import { formatSpan } from "@/components/contracts-hub/duration";
import { useHubClock } from "@/components/contracts-hub/hub-clock";
import {
	displayState,
	endsAtMs,
	fractionDone,
	isOpen,
} from "@/components/contracts-hub/hub-model";
import { describeRule } from "@/components/contracts-hub/law-words";
import { useContractsHub } from "@/components/contracts-hub/use-contracts-hub";
import { ItemTile } from "@/components/items/item-tile";
import { useMe } from "@/hooks/use-me";
import { useT } from "@/i18n/provider";
import type { Translate } from "@/i18n/translate";
import { formatNumber } from "@/lib/format";
import { HOME_WIDGET_TITLES } from "@/lib/home-widgets";

import {
	WidgetCard,
	WidgetEmpty,
	WidgetLink,
	WidgetLoading,
	WidgetThumb,
} from "../widget-card";
import { firstLoad, WidgetFailed } from "../widget-failed";

/* Only a finished contract needs it: the home page loads without it. */
const ClaimTracked = dynamic(
	() => import("./claim-tracked").then((m) => m.ClaimTracked),
	// A boundary of its own: the page stays while this loads (#2081).
	{ loading: () => null }
);

const LINK = "font-semibold text-brand-text hover:underline";

/** The name the hub card shows: a one-task quest's name is its objective. */
export function trackedName(c: HubContract): string {
	const [first] = c.tasks;
	if (c.kind === "quest" && c.tasks.length === 1 && first) {
		return first.label ?? describeRule(first.rule, first.goal).sentence;
	}
	return c.name;
}

/** "120 / 500 CP" (score), "3 / 10" (one task) or "1 / 3 tasks". */
export function trackedCount(t: Translate, c: HubContract): string {
	if (c.mode === "score") {
		return `${formatNumber(c.score)} / ${formatNumber(c.scoreGoal)} CP`;
	}
	const [first] = c.tasks;
	if (c.tasks.length === 1 && first) {
		return `${formatNumber(Math.min(first.progress, first.goal))} / ${formatNumber(first.goal)}`;
	}
	const done = c.tasks.filter((task) => task.progress >= task.goal).length;
	return t("{done} / {count} tasks", { count: c.tasks.length, done });
}

/** The clock line: time left, or grace time left once late. */
function clockLine(t: Translate, c: HubContract, nowMs: number): string | null {
	const state = displayState(c, nowMs);
	const end = state === "ready" ? null : endsAtMs(c, state);
	if (end === null) {
		return null;
	}
	const time = formatSpan(end - nowMs);
	return state === "late"
		? t("Late, {time} to finish", { time })
		: t("{time} left", { time });
}

/**
 * The contract's picture: its pack art, else its item reward (which opens
 * the reward's preview card) in its item tile, else a mark.
 */
function TrackedThumb({ c }: { c: HubContract }) {
	const item = c.rewards.find((r) => r.item)?.item ?? null;
	if (c.pack?.image) {
		return <WidgetThumb src={c.pack.image} />;
	}
	if (item) {
		return (
			<span aria-hidden="true" className="contents">
				<ItemTile
					className="cursor-[inherit]"
					item={item}
					size={40}
					tooltip={false}
				/>
			</span>
		);
	}
	return <WidgetThumb icon={TargetIcon} />;
}

function TrackedList({ hub }: { hub: ContractsHub }) {
	const t = useT();
	const now = useHubClock(Date.parse(hub.now));
	const pinned = hub.contracts
		.filter((c) => c.pinned && isOpen(displayState(c, now)))
		.slice(0, 4);
	if (pinned.length === 0) {
		return (
			<WidgetEmpty icon={TargetIcon}>
				<Link className={LINK} href="/contracts">
					Pin a contract
				</Link>{" "}
				to track it here.
			</WidgetEmpty>
		);
	}
	return (
		<ul>
			{pinned.map((c) => {
				const name = trackedName(c);
				const clock = clockLine(t, c, now);
				const done = Math.round(fractionDone(c) * 100);
				const ready = displayState(c, now) === "ready";
				return (
					<li className="flex items-center gap-2" key={c.id}>
						<Link
							className="-mx-2 flex min-w-0 flex-1 items-center gap-3 rounded-xl px-2 py-2 hover:bg-background/70"
							href="/contracts"
						>
							<TrackedThumb c={c} />
							<span className="min-w-0 flex-1">
								<span className="block truncate font-semibold text-sm">
									{name}
								</span>
								<span
									aria-label={t("{name}: {percent}% done", {
										name,
										percent: done,
									})}
									aria-valuemax={100}
									aria-valuemin={0}
									aria-valuenow={done}
									className="my-1.5 block h-1 overflow-hidden rounded-full bg-foreground/10"
									role="progressbar"
								>
									<span
										className="block h-full rounded-full bg-brand"
										style={{ width: `${done}%` }}
									/>
								</span>
								<span className="flex items-center justify-between gap-2 text-muted-foreground text-xs tabular-nums">
									<span>{trackedCount(t, c)}</span>
									{clock ? <span className="truncate">{clock}</span> : null}
								</span>
							</span>
						</Link>
						{ready ? <ClaimTracked contract={c} hub={hub} name={name} /> : null}
					</li>
				);
			})}
		</ul>
	);
}

/**
 * Tracked contracts: the contracts the player pinned on the contracts hub, from
 * `GET /api/progression/hub` (ContractsHub) under the hub page's own
 * `CONTRACTS_HUB_KEY`, so both share one cache. Signed in only; countdowns
 * run on the hub's server clock like the hub page.
 */
export function TrackedWidget() {
	const t = useT();
	const me = useMe();
	const signedIn = Boolean(me.data);
	const hub = useContractsHub(signedIn);
	let body: ReactNode;
	if (me.isPending || (signedIn && firstLoad(hub))) {
		body = <WidgetLoading rows={3} />;
	} else if (!signedIn) {
		body = (
			<WidgetEmpty icon={TargetIcon}>
				<Link className={LINK} href="/login">
					Sign in
				</Link>{" "}
				to track contracts.
			</WidgetEmpty>
		);
	} else if (hub.data) {
		body = <TrackedList hub={hub.data} />;
	} else {
		body = (
			<WidgetFailed icon={TargetIcon} queries={[hub]}>
				{t("Your contracts could not be loaded.")}
			</WidgetFailed>
		);
	}
	return (
		<WidgetCard
			action={<WidgetLink href="/contracts">{t("Contracts")}</WidgetLink>}
			title={t(HOME_WIDGET_TITLES.tracked)}
		>
			{body}
		</WidgetCard>
	);
}
