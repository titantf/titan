import { buttonVariants } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";
import Link from "next/link";

import { TwoStepShield } from "./shield";

/** Where the setup lives. */
export const SECURITY_HREF = "/settings/security" as Route;

/**
 * The banner a staff member without two-step verification sees on every
 * page (and on top of Settings, Security, where `action` is left out
 * because the button is right below).
 */
export function StaffTwoStepBanner({
	roleLabel,
	action = true,
}: {
	/** "moderator", "admin": how the site names the viewer's role. */
	roleLabel: string;
	action?: boolean;
}) {
	return (
		<section
			aria-label="Two-step verification is required for staff"
			className="flex flex-col gap-3 rounded-xl bg-warning/15 p-3 sm:flex-row sm:items-center sm:p-4"
		>
			<div className="flex min-w-0 flex-1 items-start gap-3">
				<TwoStepShield className="h-10 w-9" state="off" />
				<div className="min-w-0 space-y-0.5">
					<p className="font-semibold text-sm">
						Staff accounts must use two-step verification
					</p>
					<p className="text-sm">
						You are a {roleLabel}. The staff console stays locked until you turn
						it on. The rest of the site works as before.
					</p>
				</div>
			</div>
			{action ? (
				<Link
					className={cn(buttonVariants({ size: "sm" }), "shrink-0")}
					href={SECURITY_HREF}
				>
					Turn it on
				</Link>
			) : null}
		</section>
	);
}

/**
 * What the staff console shows instead of its pages to a staff member
 * without two-step verification: why, how long it takes, and the way there.
 */
export function StaffTwoStepBlocked({ roleLabel }: { roleLabel: string }) {
	return (
		<div className="flex min-h-[70svh] flex-col items-center justify-center gap-5 px-4 py-12 text-center">
			<TwoStepShield className="h-28 w-[6.2rem]" state="off" />
			<div className="space-y-2">
				<p className="text-muted-foreground text-sm">Staff console</p>
				<h1 className="text-balance font-display font-extrabold text-[clamp(1.75rem,8.6vw,2.5rem)] uppercase leading-[0.95]">
					Locked until you turn on two-step verification
				</h1>
			</div>
			<p className="max-w-md text-balance text-sm">
				A {roleLabel} can ban players and change items and credits. Someone who
				steals your session could do the same. So every staff account needs a
				second step: a 6-digit code from an authenticator app on your phone.
				Setting it up takes about two minutes.
			</p>
			<div className="flex flex-wrap items-center justify-center gap-2">
				<Link
					className={cn(
						buttonVariants(),
						"h-11 rounded-full bg-brand px-5 font-bold text-[15px] text-brand-foreground hover:bg-brand/90"
					)}
					href={SECURITY_HREF}
				>
					Turn on two-step verification
				</Link>
				<Link className={buttonVariants({ variant: "ghost" })} href="/">
					Back to the site
				</Link>
			</div>
			<p className="max-w-md text-muted-foreground text-xs">
				Your role and everything else on the site are unchanged. The console
				opens again as soon as it is on.
			</p>
		</div>
	);
}
