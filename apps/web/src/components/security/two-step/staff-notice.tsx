"use client";

import type { MeTwoStep } from "@hype/contracts/two-step";
import { buttonVariants } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { useMe } from "@/hooks/use-me";

import { SECURITY_PATH, SETUP_PATH } from "./destination";
import { TwoStepShield } from "./shield";

/** The setup, or the check. */
const TWO_STEP_HREF = "/two-step?next=/admin" as Route;
/** These pages say it themselves. */
const OWN_PAGES: readonly string[] = [SECURITY_PATH, SETUP_PATH];

interface Notice {
	action: string;
	text: string;
	title: string;
}

/** What the banner says; null while there is nothing to do. */
function noticeOf({ state }: MeTwoStep): Notice | null {
	switch (state) {
		case "setup":
			return {
				action: "Set it up",
				text: "Staff tools need an authenticator app or a passkey. It takes about two minutes. The rest of the site works as before.",
				title: "Set up two-step sign-in to use staff tools",
			};
		case "confirm":
			return {
				action: "Confirm",
				text: "Staff tools open after your second step, once per sign-in.",
				title: "Confirm it's you to use staff tools",
			};
		default:
			return null;
	}
}

/**
 * The banner on top of every page for a staff member whose second step
 * (#484) is still to come. Nobody else gets it.
 */
export function StaffTwoStepNotice() {
	const pathname = usePathname();
	const gate = useMe().data?.twoStep;
	const notice = gate ? noticeOf(gate) : null;
	if (!notice || OWN_PAGES.includes(pathname)) {
		return null;
	}
	return (
		<section
			aria-label="Two-step sign-in"
			className="mx-4 mt-4 flex flex-col gap-3 rounded-xl bg-warning/15 p-3 sm:flex-row sm:items-center sm:p-4 md:mx-6"
		>
			<div className="flex min-w-0 flex-1 items-start gap-3">
				<TwoStepShield className="h-10 w-9" state="off" />
				<div className="min-w-0 space-y-0.5">
					<p className="font-semibold text-sm">{notice.title}</p>
					<p className="text-sm">{notice.text}</p>
				</div>
			</div>
			<Link
				className={cn(buttonVariants({ size: "sm" }), "shrink-0")}
				href={TWO_STEP_HREF}
			>
				{notice.action}
			</Link>
		</section>
	);
}
