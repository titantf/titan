import { Button } from "@hype/ui/components/button";
import { useMutation } from "@tanstack/react-query";
import { cn } from "cn";
import {
	BellIcon,
	CoinsIcon,
	ExternalLinkIcon,
	LogInIcon,
	MessagesSquareIcon,
} from "lucide-react";
import { toast } from "sonner";

import { TILE, tileStyle } from "../lib/notification-categories";
import { cancelSignIn, openSignIn, useSignInWaits } from "../lib/sign-in";
import { errorMessage } from "../lib/tauri";
import { TitanMark } from "./logo";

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
		text: "Your level, credits, gems, lucky coins and tickets",
	},
] as const;

/**
 * Sign in with titan in the system browser (PKCE, deep link back): `open`
 * opens it, also again while it waits; `waiting` stays on until the browser
 * comes back, the sign-in fails or times out, or `cancel` gives up. The same
 * for every card on the page.
 */
export function useSignIn() {
	const waiting = useSignInWaits();
	const signIn = useMutation({
		mutationFn: openSignIn,
		onError: (error) => toast.error(errorMessage(error)),
	});
	return {
		cancel: cancelSignIn,
		open: () => signIn.mutate(),
		pending: signIn.isPending,
		waiting,
	};
}

/**
 * Signed-out state, one centred card under the brand block of the Content
 * page: sign in with titan in the system browser (PKCE, deep link back).
 * While the browser is open it waits, with a way to reopen the page or give
 * up. It goes in a scrolling column: in the middle of it, or from its top
 * when the window is too low for the whole card.
 */
export function SignInPrompt() {
	const { cancel, open, pending, waiting } = useSignIn();
	return (
		<div className="my-auto w-full max-w-[440px] shrink-0 overflow-hidden rounded-3xl bg-card">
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
							onClick={open}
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
						onClick={open}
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
