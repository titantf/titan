"use client";

import type { TwoStepStatus } from "@hype/contracts/two-step";
import { Badge } from "@hype/ui/components/badge";
import { cn } from "@hype/ui/lib/utils";
import type { ReactNode } from "react";

import { formatDate } from "@/lib/format";

import { TwoStepShield } from "./shield";
import { hasMethod } from "./use-two-step";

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

/** The second tile's line: what is set up, or what it is for. */
function methodsNote({ app, passkeys }: TwoStepStatus): string {
	const parts: string[] = [];
	if (app) {
		parts.push(`App since ${formatDate(app.enabledAt)}`);
	}
	if (passkeys.length > 0) {
		parts.push(
			passkeys.length === 1 ? "1 passkey" : `${passkeys.length} passkeys`
		);
	}
	return parts.length > 0
		? parts.join(" · ")
		: "Protects staff tools when Steam or a session is taken over.";
}

/**
 * The top of Settings, Security: the shield, the state in one big word, and
 * the two steps side by side. Off shows half a shield and the setup, its
 * children.
 */
export function StatusCard({
	children,
	status,
}: {
	/** The way to a first second step, while there is none. */
	children: ReactNode;
	status: TwoStepStatus;
}) {
	const on = hasMethod(status);
	return (
		<section
			aria-labelledby="two-step-title"
			className="space-y-4 rounded-xl bg-card p-4 sm:p-5"
		>
			<div className="flex items-center gap-4 sm:gap-5">
				<TwoStepShield
					className="h-[5.5rem] w-[4.9rem]"
					state={on ? "on" : "off"}
				/>
				<div className="min-w-0 flex-1 space-y-1">
					<h2
						className="font-medium text-muted-foreground text-sm"
						id="two-step-title"
					>
						Two-step sign-in
					</h2>
					<p className="font-display font-extrabold text-5xl uppercase leading-[0.9]">
						{on ? "On" : "Off"}
					</p>
				</div>
			</div>
			<p className="max-w-prose text-sm">
				{on
					? "Every new sign-in asks for your second step before staff tools open. Important staff actions ask again."
					: "Staff accounts need a second step after Steam: a 6-digit code from an authenticator app, or a passkey (your fingerprint, face or device PIN). Setting it up takes about two minutes, and you can have both."}
			</p>
			{!on && children}
			<ol className="grid gap-2 sm:grid-cols-2">
				<StepTile
					badge="Always on"
					n={1}
					note="Your Steam password and Steam Guard. We never see them."
					on
					title="Steam sign-in"
				/>
				<StepTile
					badge={on ? "On" : "Not set up"}
					n={2}
					note={methodsNote(status)}
					on={on}
					title="Authenticator app or passkey"
				/>
			</ol>
		</section>
	);
}
