"use client";

import { formatLeft } from "@hype/contracts/guilds-week";
import { Button, buttonVariants } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { ArrowUpRightIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { Panel } from "../parts";
import type { ContractOffer, GuildContract, HqActions } from "../types";

function Tool({
	children,
	label,
	note,
}: {
	children: ReactNode;
	label: string;
	note: string;
}) {
	return (
		<li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3 first:pt-0 last:pb-0">
			<div className="min-w-0">
				<p className="font-semibold text-sm">{label}</p>
				<p className="text-muted-foreground text-xs">{note}</p>
			</div>
			{children}
		</li>
	);
}

/**
 * What officers and the owner can do in this layer: pick the week's third
 * contract and pin one contract for everybody. Members, invites and ranks
 * are the manage page (/guilds/[tag]/manage); this only links there.
 */
export function OfficerTools({
	actions,
	className,
	contracts,
	manageHref,
	nowMs,
	offer,
	onOpenPick,
}: {
	actions: HqActions;
	className?: string;
	contracts: GuildContract[];
	manageHref: string;
	nowMs: number;
	offer: ContractOffer | null;
	onOpenPick: () => void;
}) {
	const weekly = contracts.filter((c) => c.slot === "weekly");
	const third = weekly.find((c) => c.pickedBy);
	const pinned = weekly.find((c) => c.pinned);
	return (
		<Panel
			aside="Officers and the owner"
			className={className}
			id="officer-tools"
			title="Officer tools"
		>
			<ul className="divide-y">
				<Tool
					label="Third contract"
					note={
						offer
							? `Not picked. ${formatLeft(new Date(offer.closesAt).getTime() - nowMs)} left.`
							: `${third?.title ?? "Picked"}, picked by ${third?.pickedBy?.name ?? "an officer"}. Final for this week.`
					}
				>
					{offer ? <Button onClick={onOpenPick}>Choose contract</Button> : null}
				</Tool>
				<Tool
					label="Pinned contract"
					note="Shown first to every member, with a Focus mark."
				>
					<fieldset className="flex flex-wrap gap-1.5">
						<legend className="sr-only">Pinned contract</legend>
						{weekly.map((c) => (
							<Button
								aria-pressed={c.pinned}
								className={cn(
									c.pinned &&
										"bg-foreground text-background hover:bg-foreground/85"
								)}
								key={c.id}
								onClick={() => actions.onPin(c.id, !c.pinned)}
								size="sm"
								variant="outline"
							>
								{c.title}
							</Button>
						))}
						{pinned ? null : (
							<span className="self-center text-muted-foreground text-xs">
								None pinned
							</span>
						)}
					</fieldset>
				</Tool>
				<Tool
					label="Members, invites and ranks"
					note="On the guild's members page."
				>
					<Link
						className={buttonVariants({ variant: "outline" })}
						href={manageHref as Route}
					>
						Manage members
						<ArrowUpRightIcon aria-hidden="true" />
					</Link>
				</Tool>
			</ul>
		</Panel>
	);
}
