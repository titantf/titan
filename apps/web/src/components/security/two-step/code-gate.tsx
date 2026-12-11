"use client";

import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import type { ReactNode } from "react";
import { useState } from "react";

import { CodePrompt } from "./code-prompt";
import type { RecoveryActions } from "./lost-phone";
import { TwoStepShield } from "./shield";
import type { VerifyFailure, VerifyRequest } from "./types";

/**
 * Runs the protected action with the code the player typed. Resolves to null
 * when the server accepted it (the action is done), or to the refusal.
 */
export type GatedRun = (
	request: VerifyRequest
) => Promise<VerifyFailure | null>;

/** What the dialog asks a code for. */
export interface CodeAsk {
	/** One or two plain sentences: what happens when the code is right. */
	description: ReactNode;
	run: GatedRun;
	/** The thing at stake (an item and its price, the new trade URL…). */
	summary?: ReactNode;
	title: string;
}

export interface CodeGate {
	/** The last thing asked for (kept while the dialog closes). */
	ask: CodeAsk | null;
	close: () => void;
	failure: VerifyFailure | null;
	isOpen: boolean;
	open: (ask: CodeAsk) => void;
	pending: boolean;
	verify: (request: VerifyRequest) => void;
}

/**
 * The state of one code dialog. A page that has a protected action calls
 * `gate.open({ title, description, summary, run })` when `needsCode()` says
 * so (or when the server answers "code required"), and renders one
 * `<CodeGateDialog gate={gate} />`.
 */
export function useCodeGate(): CodeGate {
	const [ask, setAsk] = useState<CodeAsk | null>(null);
	const [isOpen, setIsOpen] = useState(false);
	const [failure, setFailure] = useState<VerifyFailure | null>(null);
	const [pending, setPending] = useState(false);
	return {
		ask,
		close: () => setIsOpen(false),
		failure,
		isOpen,
		open: (next) => {
			setFailure(null);
			setAsk(next);
			setIsOpen(true);
		},
		pending,
		verify: (request) => {
			if (!(ask && isOpen) || pending) {
				return;
			}
			setPending(true);
			ask
				.run(request)
				.then((refused) => {
					if (refused) {
						setFailure(refused);
					} else {
						setIsOpen(false);
					}
				})
				.finally(() => setPending(false));
		},
	};
}

/** The code prompt as a dialog over the page the action was started on. */
export function CodeGateDialog({
	gate,
	now,
	recovery,
}: {
	gate: CodeGate;
	now: number;
	recovery: RecoveryActions;
}) {
	const { ask } = gate;
	return (
		<Dialog
			onOpenChange={(open) => {
				if (!open) {
					gate.close();
				}
			}}
			open={gate.isOpen}
		>
			<DialogContent className="sm:max-w-md">
				{ask ? (
					<>
						<DialogHeader className="flex-row items-center gap-3 pr-8">
							<TwoStepShield className="h-11 w-10" state="on" />
							<div className="min-w-0 space-y-1">
								<p className="text-muted-foreground text-xs">
									Two-step verification
								</p>
								<DialogTitle className="leading-snug">{ask.title}</DialogTitle>
							</div>
						</DialogHeader>
						{ask.summary}
						<DialogDescription>{ask.description}</DialogDescription>
						<CodePrompt
							context="action"
							failure={gate.failure}
							now={now}
							onVerify={gate.verify}
							pending={gate.pending}
							recovery={recovery}
						/>
					</>
				) : null}
			</DialogContent>
		</Dialog>
	);
}
