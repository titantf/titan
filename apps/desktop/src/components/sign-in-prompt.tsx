import { Button } from "@hype/ui/components/button";
import { cn } from "cn";
import {
	BellIcon,
	CoinsIcon,
	ExternalLinkIcon,
	LogInIcon,
	MessagesSquareIcon,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

import { TILE, tileStyle } from "../lib/notification-categories";
import { useCommand, useEvent } from "../lib/queries";
import { call } from "../lib/tauri";
import { TitanMark } from "./logo";

/** Matches the app's own limit on a sign-in started in the browser. */
const SIGN_IN_TIMEOUT_MS = 10 * 60 * 1000;

/** What an account adds to the launcher, in the tile colours of the bell. */
const ADDS = [
	{
		hue: 262,
		icon: MessagesSquareIcon,
		text: "Chat with players on every Titan server",
	},
	{
		hue: 222,
		icon: BellIcon,
		text: "Your titan.tf notifications, as they arrive",
	},
	{
		hue: 88,
		icon: CoinsIcon,
		text: "Your level, credits, gems and lucky coins",
	},
] as const;

/**
 * Sign in with titan in the system browser (PKCE, deep link back): `start`
 * opens it, `waiting` stays on until the browser comes back, the sign-in
 * fails or times out, or `cancel` gives up. `reopen` opens the page again.
 */
export function useSignIn() {
	const [waiting, setWaiting] = useState(false);
	const signIn = useCommand("start_sign_in", [], {
		error: () => setWaiting(false),
	});
	const start = () => {
		setWaiting(true);
		signIn.mutate(undefined);
	};
	const cancel = useCallback(() => {
		setWaiting(false);
		call("cancel_sign_in").catch(() => undefined);
	}, []);

	useEffect(() => {
		if (!waiting) {
			return;
		}
		const timer = setTimeout(() => {
			cancel();
			toast.error("Sign-in timed out. Try again.");
		}, SIGN_IN_TIMEOUT_MS);
		return () => clearTimeout(timer);
	}, [waiting, cancel]);

	const stopWaiting = useCallback(() => setWaiting(false), []);
	useEvent("auth://error", stopWaiting);
	useEvent("auth://changed", stopWaiting);

	return {
		cancel,
		pending: signIn.isPending,
		reopen: () => signIn.mutate(undefined),
		start,
		waiting,
	};
}

/**
 * Signed-out state, one centred card under the brand block of the Content
 * page: sign in with titan in the system browser (PKCE, deep link back).
 * While the browser is open it waits, with a way to reopen the page or give
 * up.
 */
export function SignInPrompt() {
	const { cancel, pending, reopen, start, waiting } = useSignIn();
	return (
		<div className="w-full max-w-[440px] overflow-hidden rounded-3xl bg-card">
			<div className="ln-hero px-7 pt-6 pb-7">
				<TitanMark className="ln-hero-mark" />
				<p className="font-semibold text-xs uppercase tracking-[0.14em]">
					{waiting ? "Waiting for titan.tf" : "Titan account"}
				</p>
				<h2 className="mt-3 max-w-[16rem] font-display font-extrabold text-[2.25rem] uppercase leading-[0.95] tracking-tight">
					{waiting ? "Finish in your browser" : "Sign in to Titan"}
				</h2>
			</div>
			{waiting ? (
				<div className="space-y-5 p-7">
					<p className="text-[15px] leading-snug">
						Sign in on titan.tf. This window picks it up when you're done.
					</p>
					<div className="flex gap-2">
						<Button
							className="h-11 flex-1 rounded-full"
							disabled={pending}
							onClick={reopen}
							variant="secondary"
						>
							<ExternalLinkIcon data-icon="inline-start" />
							Open browser again
						</Button>
						<Button
							className="h-11 rounded-full px-5"
							onClick={cancel}
							variant="ghost"
						>
							Cancel
						</Button>
					</div>
				</div>
			) : (
				<div className="space-y-5 p-7">
					<ul className="space-y-2.5">
						{ADDS.map((add) => (
							<li
								className="flex items-center gap-3 font-medium text-sm"
								key={add.text}
							>
								<span
									aria-hidden="true"
									className={cn(TILE, "size-9 rounded-xl [&_svg]:size-4")}
									style={tileStyle(add.hue)}
								>
									<add.icon />
								</span>
								{add.text}
							</li>
						))}
					</ul>
					<Button
						className="h-11 w-full rounded-full bg-brand font-semibold text-brand-foreground hover:bg-brand/90"
						disabled={pending}
						onClick={start}
					>
						<LogInIcon data-icon="inline-start" />
						Sign in with Titan
					</Button>
					<p className="text-center text-muted-foreground text-xs">
						You finish in your browser and come straight back.
					</p>
				</div>
			)}
		</div>
	);
}
