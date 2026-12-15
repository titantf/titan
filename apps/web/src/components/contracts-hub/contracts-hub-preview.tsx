"use client";

import { HOUR } from "@hype/contracts/contract-time";
import { Button } from "@hype/ui/components/button";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { toast } from "@/lib/toast";
import { ContractsHubView } from "./contracts-hub-view";
import { rewardsLine } from "./hub-words";
import { claim, drop, pin, play, report, start } from "./sample-actions";
import { type SampleState, sampleHub } from "./sample-hub";
import type { ContractsHub, HubActions, HubFilter } from "./types";

const STATES: { id: SampleState; label: string }[] = [
	{ id: "busy", label: "Busy" },
	{ id: "empty", label: "New player" },
	{ id: "signed-out", label: "Signed out" },
	{ id: "loading", label: "Loading" },
];

/**
 * The hub on sample data (dev preview, no API call). Claiming, pinning,
 * dropping and reporting change the sample the way the server would;
 * "Play 30 min" moves every running contract on, "Skip 1 hour" moves the
 * clock, so timers, estimates and late states can be tried by hand.
 */
export function ContractsHubPreview({
	now,
	state,
}: {
	/** The server clock of this request, in ms. */
	now: number;
	state: SampleState;
}) {
	// The clock the sample "server" answers with: `base` at the moment it was
	// set, plus the time since.
	const [base, setBase] = useState(now);
	const [hub, setHub] = useState<ContractsHub>(() => sampleHub(now, state));
	const [filter, setFilter] = useState<HubFilter>({
		kind: "all",
		show: "open",
	});
	const [pending, setPending] = useState<string[]>([]);
	const baseAt = useRef(0);
	useEffect(() => {
		baseAt.current = Date.now();
	}, []);
	const serverNow = () => base + (Date.now() - baseAt.current);

	const actions: HubActions = {
		onClaim: (ids) => {
			setPending(ids);
			setTimeout(() => {
				const at = serverNow();
				const paid = hub.contracts.filter(
					(c) => ids.includes(c.id) && c.status === "complete"
				);
				setHub((h) => claim(h, ids, new Date(at).toISOString()));
				setPending([]);
				toast.success(
					paid.length === 1 ? `${paid[0]?.name} claimed` : "Rewards claimed",
					{
						description: `You received ${rewardsLine(paid.flatMap((c) => c.rewards))}.`,
					}
				);
			}, 500);
		},
		onDrop: (id) => {
			const dropped = hub.contracts.find((c) => c.id === id);
			setHub((h) => drop(h, id));
			toast.success(`${dropped?.name} dropped`, {
				description: "The drop fee was taken from your credits.",
			});
		},
		onPin: (id, pinned) => setHub((h) => pin(h, id, pinned)),
		onStart: (id) => setHub((h) => start(h, id)),
		onReport: (id) => {
			setHub((h) => report(h, id));
			toast.success("Report sent", {
				description: "Staff see it in the reported quests list.",
			});
		},
		pending,
	};

	return (
		<>
			<div className="border-b bg-tint px-4 py-2 text-xs">
				<div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-4 gap-y-2">
					<span className="font-semibold">Sample data</span>
					<span className="flex flex-wrap gap-1">
						{STATES.map((s) => (
							<Link
								aria-current={s.id === state ? "page" : undefined}
								className="rounded-full px-2 py-0.5 hover:bg-tint-strong aria-[current=page]:bg-primary aria-[current=page]:text-primary-foreground"
								href={`/contracts-hub-preview?state=${s.id}`}
								key={s.id}
							>
								{s.label}
							</Link>
						))}
					</span>
					<span className="flex gap-1.5">
						<Button
							onClick={() => setHub((h) => play(h, 1800, serverNow()))}
							size="xs"
							variant="outline"
						>
							Play 30 min
						</Button>
						<Button
							onClick={() => {
								setBase(serverNow() + HOUR);
								baseAt.current = Date.now();
							}}
							size="xs"
							variant="outline"
						>
							Skip 1 hour
						</Button>
					</span>
				</div>
			</div>
			<ContractsHubView
				actions={actions}
				filter={filter}
				hub={{ ...hub, now: new Date(base).toISOString() }}
				loading={state === "loading"}
				onFilterChange={setFilter}
			/>
		</>
	);
}
