/**
 * "Are you 16 or older" (titan.tf's components/age/age-confirm.tsx), asked
 * once per account after signing in. Closing it puts it off: it comes back on
 * the pages that can't load without an answer, and from Home and Account.
 */
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import { answeredAge, needsAge, putOffAge, useAgePutOff } from "../lib/age";
import { keys, useAccount, useCommand } from "../lib/queries";
import { errorMessage } from "../lib/tauri";
import type { Account } from "../lib/types";
import type { PageId } from "./sidebar";

/** Empty or refused for an account without an answer. */
const NEEDS_ANSWER: ReadonlySet<PageId> = new Set<PageId>([
	"account",
	"chat",
	"feed",
]);

export function AgeQuestion({ page }: { page: PageId }) {
	const client = useQueryClient();
	const me = useAccount().data;
	const asks = needsAge(me);
	const putOff = useAgePutOff();
	const [error, setError] = useState<string | null>(null);
	const [justRefused, setJustRefused] = useState(false);
	const answer = useCommand("answer_age", [keys.account], {
		error: (e) => setError(errorMessage(e)),
		quiet: () => true,
		success: ({ signedOut }) => {
			setJustRefused(signedOut);
			// The question leaves at the answer, not once the account is read again.
			client.setQueryData<Account | null>(keys.account, (now) =>
				answeredAge(now, signedOut)
			);
			return null;
		},
	});
	const signOut = useCommand("sign_out", [keys.account]);
	// An account that said so before, signing in again, is told the same.
	const refused = justRefused || me?.age?.bracket === "under16";

	useEffect(() => {
		if (!asks || NEEDS_ANSWER.has(page)) {
			putOffAge(false);
		}
	}, [asks, page]);

	const send = (sixteen: boolean) => {
		setError(null);
		answer.mutate({ sixteen });
	};
	const leave = () => {
		setJustRefused(false);
		if (me) {
			signOut.mutate(undefined);
		}
	};

	return (
		<>
			<Dialog
				onOpenChange={(open) => {
					if (!(open || answer.isPending)) {
						setError(null);
						putOffAge(true);
					}
				}}
				open={asks && !putOff}
			>
				<DialogContent className="sm:max-w-md">
					<DialogHeader>
						<DialogTitle>Confirm your age</DialogTitle>
						<DialogDescription>
							Titan is for players aged 16 and older.
						</DialogDescription>
					</DialogHeader>
					<p>
						By continuing you confirm that you are 16 or older and agree to the{" "}
						<TermsLink />.
					</p>
					{error ? (
						<p className="text-destructive" role="alert">
							{error}
						</p>
					) : null}
					<DialogFooter>
						<Button
							busy={answer.isPending}
							onClick={() => send(false)}
							variant="outline"
						>
							I'm under 16
						</Button>
						<Button busy={answer.isPending} onClick={() => send(true)}>
							Confirm I'm 16 or older
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>
			<Dialog
				onOpenChange={(open) => {
					if (!open) {
						leave();
					}
				}}
				open={refused}
			>
				<DialogContent className="sm:max-w-md" showCloseButton={false}>
					<DialogHeader>
						<DialogTitle>You can't use your Titan account</DialogTitle>
						<DialogDescription>
							Titan is for players aged 16 and older, so we signed you out. Your
							account and everything in it are kept.
						</DialogDescription>
					</DialogHeader>
					<DialogFooter>
						<Button busy={signOut.isPending} onClick={leave}>
							OK
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>
		</>
	);
}

function TermsLink() {
	const openSite = useCommand("open_site");
	return (
		<button
			className="underline underline-offset-2"
			onClick={() => openSite.mutate({ path: "/terms" })}
			type="button"
		>
			Terms of Service
		</button>
	);
}

/** Opens the question again: Home's account card and the Account page. */
export function AnswerAge() {
	return (
		<div className="space-y-3">
			<p className="text-sm leading-snug">
				Confirm your age to use the Feed, chat and notifications.
			</p>
			<Button
				className="rounded-full"
				onClick={() => putOffAge(false)}
				variant="secondary"
			>
				Confirm your age
			</Button>
		</div>
	);
}
