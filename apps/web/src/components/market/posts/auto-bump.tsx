"use client";

// The bump timer and the Titan+ auto-bump switch of an own listing, for both
// kinds of the Outpost, and the switch on a titan trade post.
import {
	type AutoBumpState,
	OUTPOST_BUMP_MINUTES,
} from "@hype/contracts/outpost-limits";
import { Label } from "@hype/ui/components/label";
import { Switch } from "@hype/ui/components/switch";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { type ReactNode, useEffect, useId, useState } from "react";

import { api } from "@/lib/api-client";
import { changeRows, instantViews, useInstantSave } from "@/lib/instant-save";
import { toast } from "@/lib/toast";

import { errorMessage, MARKET_KEY } from "../use-market-action";
import { POSTS_KEY, type TradePost, type TradePostUsage } from "./types";

/**
 * Whole minutes until `iso`, refreshed every 15 s. Null until mounted, so the
 * server HTML and the first client render agree (the clock differs).
 */
export function useMinutesUntil(iso: string): number | null {
	const [minutes, setMinutes] = useState<number | null>(null);
	useEffect(() => {
		const update = () =>
			setMinutes(
				Math.max(0, Math.ceil((new Date(iso).getTime() - Date.now()) / 60_000))
			);
		update();
		const timer = setInterval(update, 15_000);
		return () => clearInterval(timer);
	}, [iso]);
	return minutes;
}

const PlusLink = () => (
	<Link className="underline underline-offset-2" href="/plus">
		Titan+
	</Link>
);

/** What the switch does now, in a few words. */
function stateText(
	state: AutoBumpState | undefined,
	plus: boolean | undefined,
	wait: number | null
): ReactNode {
	if (state === "paused") {
		return (
			<>
				Paused until you have <PlusLink /> again
			</>
		);
	}
	if (state === "stopped") {
		return "Paused: items are missing or can't be traded";
	}
	if (state === "on") {
		return wait ? `Next bump in ${wait} min` : "Next bump within a minute";
	}
	return plus === false ? (
		<>
			A <PlusLink /> perk
		</>
	) : (
		`Back to the top every ${OUTPOST_BUMP_MINUTES} min`
	);
}

/**
 * "Auto-bump" of one open listing. Without Titan+ it can only be switched
 * off; the server decides.
 */
export function AutoBumpSwitch({
	nextBumpAt,
	onChange,
	plus,
	state,
}: {
	nextBumpAt: string;
	onChange: (on: boolean) => void;
	/** The owner has Titan+ now; undefined while that is read. */
	plus: boolean | undefined;
	/** Undefined when it is off. */
	state: AutoBumpState | undefined;
}) {
	const id = useId();
	const wait = useMinutesUntil(nextBumpAt);
	return (
		<div className="flex flex-wrap items-center gap-x-2 gap-y-1">
			<Switch
				aria-describedby={`${id}-state`}
				checked={state !== undefined}
				disabled={state === undefined && !plus}
				id={id}
				onCheckedChange={onChange}
				size="sm"
			/>
			<Label htmlFor={id}>Auto-bump</Label>
			<span
				className="text-muted-foreground text-xs tabular-nums"
				id={`${id}-state`}
			>
				{stateText(state, plus, wait)}
			</span>
		</div>
	);
}

/** The caller's use of the titan posting limits, and whether they have Titan+. */
export function usePostUsage() {
	return useQuery({
		queryFn: () => api.get<TradePostUsage>("/api/market/posts/usage"),
		queryKey: [...POSTS_KEY, "usage"],
	});
}

/** The switch of the caller's own open trade post. */
export function PostAutoBump({ post }: { post: TradePost }) {
	const client = useQueryClient();
	const usage = usePostUsage();
	const { id } = post;
	const bumped = (row: TradePost, on: boolean): TradePost => ({
		...row,
		autoBump: on ? "on" : undefined,
	});
	const save = useInstantSave<boolean, TradePost>({
		failed: () => "Auto-bump was not changed",
		onSaved: (_post, on) => {
			toast.success(on ? "Auto-bump is on." : "Auto-bump is off.");
		},
		reason: errorMessage,
		refresh: () => {
			client.invalidateQueries({ queryKey: MARKET_KEY });
		},
		save: (on) =>
			api.put<TradePost>(`/api/market/posts/${id}/auto-bump`, { on }),
		scope: [...POSTS_KEY, "auto-bump", id],
		views: () => [
			...instantViews<unknown, boolean>(client, [...POSTS_KEY, "mine"], {
				show: (data, on) =>
					changeRows<TradePost, unknown>(
						data,
						(row) => row.id === id,
						(row) => bumped(row, on)
					),
			}),
			...instantViews<{ post: TradePost }, boolean>(
				client,
				[...POSTS_KEY, "detail", id],
				{ show: (data, on) => ({ ...data, post: bumped(data.post, on) }) }
			),
		],
	});
	return (
		<AutoBumpSwitch
			nextBumpAt={post.nextBumpAt}
			onChange={(on) => save.mutate(on)}
			plus={usage.data?.plus}
			state={post.autoBump}
		/>
	);
}
