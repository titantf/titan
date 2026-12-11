"use client";

import { Avatar, AvatarImage } from "@hype/ui/components/avatar";
import { Button } from "@hype/ui/components/button";

import { Logo } from "@/components/site/logo";
import type { CodePromptProps } from "./code-prompt";
import { CodePrompt } from "./code-prompt";
import { TwoStepShield } from "./shield";
import type { TwoStepPlayer } from "./types";

/**
 * The second step of signing in on a new device, in the look of the sign-in
 * page: Steam is done, the code is missing. Same prompt as the dialog.
 */
export function SignInStep({
	player,
	onSignOut,
	...prompt
}: Omit<CodePromptProps, "context"> & {
	player: TwoStepPlayer;
	/** Drop the half-done sign-in ("Not you?"). */
	onSignOut: () => void;
}) {
	return (
		<div className="flex min-h-[80svh] flex-col items-center justify-center gap-6 px-4 py-8">
			<Logo className="text-[4rem]" />
			<div className="bg-card w-full max-w-sm space-y-5 rounded-xl p-5 sm:p-6">
				<div className="flex items-center gap-3">
					<TwoStepShield className="h-11 w-10" state="on" />
					<div className="min-w-0 space-y-0.5">
						<p className="text-muted-foreground text-xs">
							Step 2 of 2 · Two-step verification
						</p>
						<h1 className="text-lg leading-tight font-semibold tracking-tight">
							Enter your code
						</h1>
					</div>
				</div>
				<p className="bg-tint flex items-center gap-2 rounded-lg px-3 py-2 text-sm">
					<Avatar size="sm">
						<AvatarImage alt="" src={player.avatar} />
					</Avatar>
					<span className="min-w-0 truncate">
						Steam sign-in done as{" "}
						<span className="font-medium">{player.name}</span>
					</span>
				</p>
				<CodePrompt context="sign-in" {...prompt} />
			</div>
			<p className="text-muted-foreground max-w-sm text-center text-xs">
				You see this because this device is new, or its 30 days are over.{" "}
				<Button
					className="h-auto px-0 py-0 text-xs underline"
					onClick={onSignOut}
					variant="link"
				>
					Not {player.name}? Sign out
				</Button>
			</p>
		</div>
	);
}
