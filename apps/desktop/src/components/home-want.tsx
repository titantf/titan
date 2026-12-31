import { Button } from "@hype/ui/components/button";
import { Skeleton } from "@hype/ui/components/skeleton";
import { ExternalLinkIcon, LogInIcon } from "lucide-react";
import { lazy, type ReactNode, Suspense } from "react";

import { useConnection } from "../lib/connection";
import { useAccount } from "../lib/queries";
import { HomeCard } from "./home-card";
import { useSignIn } from "./sign-in-prompt";
import type { RowWantProps } from "./want-parts";

// The website's code for it: its own chunk, read only when signed in.
const parts = () => import("./want-parts");
const WantRows = lazy(() => parts().then((m) => ({ default: m.WantRows })));
const WantPick = lazy(() => parts().then((m) => ({ default: m.WantPick })));
const RowWant = lazy(() => parts().then((m) => ({ default: m.RowWant })));

/** "I want to play this" on a quiet server's row. */
export function ServerWant(props: RowWantProps) {
	return (
		<Suspense fallback={props.fallback}>
			<RowWant {...props} />
		</Suspense>
	);
}

function SignedOut() {
	const signIn = useSignIn();
	return (
		<>
			<p className="text-muted-foreground text-sm leading-snug">
				{signIn.waiting
					? "Sign in on titan.tf. This window picks it up when you're done."
					: "Sign in to see what other players want to play, and to join them."}
			</p>
			<div>
				<Button
					className="rounded-full"
					disabled={signIn.pending}
					onClick={signIn.open}
					variant="secondary"
				>
					{signIn.waiting ? (
						<ExternalLinkIcon data-icon="inline-start" />
					) : (
						<LogInIcon data-icon="inline-start" />
					)}
					{signIn.waiting ? "Open the page again" : "Sign in to join"}
				</Button>
			</div>
		</>
	);
}

const LOADING = <Skeleton className="h-28" />;

/**
 * Who wants to play what (#2202): the website's list, from the same data as
 * its Play page, with the way to add something and to start a party.
 */
export function WantCard() {
	const account = useAccount();
	const online = useConnection().state === "online";
	const ready = online && Boolean(account.data);

	let body: ReactNode;
	if (account.isPending) {
		body = LOADING;
	} else if (ready) {
		body = (
			<Suspense fallback={LOADING}>
				<WantRows />
			</Suspense>
		);
	} else if (online && account.data === null) {
		body = <SignedOut />;
	} else {
		body = (
			<p className="text-muted-foreground text-sm">
				What players want to play shows here once titan.tf answers.
			</p>
		);
	}

	return (
		<HomeCard
			action={
				ready ? (
					<Suspense fallback={null}>
						<WantPick />
					</Suspense>
				) : undefined
			}
			// The website's list has squarer buttons; Home's are all round.
			className="[&_button]:rounded-full"
			title="Who wants to play"
		>
			{body}
		</HomeCard>
	);
}
