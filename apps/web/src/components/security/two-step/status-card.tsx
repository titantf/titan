"use client";

import { Badge } from "@hype/ui/components/badge";
import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import type { ReactNode } from "react";

import { RelativeTime } from "@/components/site/relative-time";
import { formatDate } from "@/lib/format";

import { TwoStepShield } from "./shield";
import type { TwoStepStatus } from "./types";

function StepTile({
	n,
	title,
	note,
	badge,
	on,
}: {
	n: number;
	title: string;
	note: ReactNode;
	badge: string;
	on: boolean;
}) {
	return (
		<li
			className={cn(
				"flex items-start gap-3 rounded-lg p-3",
				on
					? "bg-tint"
					: "border border-muted-foreground/60 border-dashed bg-transparent"
			)}
		>
			<span
				aria-hidden="true"
				className={cn(
					"flex size-7 shrink-0 items-center justify-center rounded-full font-display font-extrabold text-sm tabular-nums",
					on
						? "bg-brand text-brand-foreground"
						: "border border-muted-foreground/60 border-dashed text-muted-foreground"
				)}
			>
				{n}
			</span>
			<div className="min-w-0 flex-1 space-y-0.5">
				<div className="flex flex-wrap items-center gap-x-2 gap-y-1">
					<p className="font-medium text-sm">{title}</p>
					<Badge variant={on ? "secondary" : "outline"}>{badge}</Badge>
				</div>
				<p className="text-muted-foreground text-xs">{note}</p>
			</div>
		</li>
	);
}

/**
 * The top of Settings, Security: the shield, the state in one big word, and
 * the two steps side by side. Off shows half a shield and the button to turn
 * it on; on shows since when and when a code was last used.
 */
export function StatusCard({
	status,
	starting = false,
	onStart,
	onTurnOff,
}: {
	status: TwoStepStatus;
	/** "Turn on" was clicked and the setup is being made. */
	starting?: boolean;
	onStart: () => void;
	onTurnOff: () => void;
}) {
	const { enabled } = status;
	return (
		<section
			aria-labelledby="two-step-title"
			className="space-y-4 rounded-xl bg-card p-4 sm:p-5"
		>
			<div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:gap-5">
				<div className="flex items-center gap-4 sm:contents">
					<TwoStepShield
						className="h-[5.5rem] w-[4.9rem]"
						state={enabled ? "on" : "off"}
					/>
					<div className="min-w-0 flex-1 space-y-1">
						<h2
							className="font-medium text-muted-foreground text-sm"
							id="two-step-title"
						>
							Two-step verification
						</h2>
						<p className="font-display font-extrabold text-5xl uppercase leading-[0.9]">
							{enabled ? "On" : "Off"}
						</p>
					</div>
				</div>
				{enabled ? (
					<div className="flex flex-col items-start gap-1 sm:items-end">
						<Button
							disabled={status.required}
							onClick={onTurnOff}
							size="sm"
							variant="outline"
						>
							Turn off
						</Button>
						{status.required ? (
							<p className="text-muted-foreground text-xs sm:text-right">
								Staff accounts cannot turn it off.
							</p>
						) : null}
					</div>
				) : (
					<Button
						className="h-11 rounded-full bg-brand px-5 font-bold text-[15px] text-brand-foreground hover:bg-brand/90"
						disabled={starting}
						onClick={onStart}
					>
						{starting ? "Getting ready…" : "Turn on two-step verification"}
					</Button>
				)}
			</div>
			<p className="max-w-prose text-sm">
				{enabled
					? "A new device, and the actions you pick below, need a 6-digit code from the authenticator app on your phone."
					: "Right now, anyone who gets into your Steam account or a browser you left signed in can trade away your items and credits. With this on, they also need a 6-digit code from an authenticator app on your phone. Setting it up takes about two minutes."}
			</p>
			<ol className="grid gap-2 sm:grid-cols-2">
				<StepTile
					badge="Always on"
					n={1}
					note="Your Steam password and Steam Guard. We never see them."
					on
					title="Steam sign-in"
				/>
				<StepTile
					badge={enabled ? "On" : "Not set up"}
					n={2}
					note={
						enabled ? (
							<>
								On since {formatDate(status.enabledAt)}
								{status.lastUsedAt ? (
									<>
										{" · last used "}
										<RelativeTime date={status.lastUsedAt} />
									</>
								) : null}
							</>
						) : (
							"Protects your Titan account when Steam or a session is taken over."
						)
					}
					on={enabled}
					title="Code from your authenticator app"
				/>
			</ol>
		</section>
	);
}
