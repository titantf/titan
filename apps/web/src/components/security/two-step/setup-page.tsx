import { buttonVariants } from "@hype/ui/components/button";
import Link from "next/link";

import { SetupFlow } from "./setup-flow";
import { TwoStepShield } from "./shield";

/**
 * What a staff member without a second step sees when they open a staff page
 * (#484): why, and the setup itself. They go on to that page afterwards.
 */
export function TwoStepSetupPage({
	accountName,
	destination,
}: {
	accountName: string;
	destination: string | null;
}) {
	return (
		<div className="mx-auto w-full max-w-2xl space-y-5">
			<header className="flex items-start gap-4">
				<TwoStepShield
					className="h-16 w-[3.6rem] sm:h-20 sm:w-[4.5rem]"
					state="off"
				/>
				<div className="min-w-0 space-y-2">
					<h1 className="text-balance font-display font-extrabold text-[clamp(1.75rem,8vw,2.5rem)] uppercase leading-[0.95]">
						Set up two-step sign-in
					</h1>
					<p className="max-w-prose text-sm">
						Staff can ban players and change items and credits. Someone who gets
						into your Steam account could do the same, so staff tools need a
						second step. It takes about two minutes, and then you go on to the
						page you wanted.
					</p>
				</div>
			</header>
			<SetupFlow accountName={accountName} destination={destination} />
			<div className="flex flex-wrap items-center justify-between gap-3">
				<p className="text-muted-foreground text-xs">
					The rest of the site works as before.
				</p>
				<Link
					className={buttonVariants({ size: "sm", variant: "ghost" })}
					href="/"
				>
					Back to the site
				</Link>
			</div>
		</div>
	);
}

/** The end for somebody who came from a staff button or the launcher. */
export function TwoStepDone() {
	return (
		<section
			aria-labelledby="two-step-done-title"
			className="mx-auto flex w-full max-w-md flex-col items-center gap-4 rounded-xl bg-card p-6 text-center"
		>
			<TwoStepShield className="h-20 w-[4.5rem]" state="on" />
			<div className="space-y-2">
				<h1
					className="font-display font-extrabold text-2xl uppercase leading-none"
					id="two-step-done-title"
				>
					Staff tools are open
				</h1>
				<p className="text-balance text-sm">
					Go back to where you came from. What you pressed there works now.
				</p>
			</div>
			<Link className={buttonVariants({ variant: "outline" })} href="/">
				Back to the site
			</Link>
		</section>
	);
}
