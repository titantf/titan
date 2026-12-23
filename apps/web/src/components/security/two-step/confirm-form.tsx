"use client";

import type {
	ConfirmInput,
	ConfirmMethod,
	ConfirmResult,
} from "@hype/contracts/two-step";
import { Button } from "@hype/ui/components/button";
import { FieldError } from "@hype/ui/components/field";
import { useMutation } from "@tanstack/react-query";
import { KeyRoundIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { api } from "@/lib/api-client";
import { toast } from "@/lib/toast";

import { AppCodeForm, RecoveryCodeForm } from "./code-forms";
import {
	answerPasskey,
	passkeysSupported,
	TWO_STEP_API,
} from "./passkey-browser";
import {
	type CheckFailure,
	failureOf,
	isLocked,
	lockWait,
} from "./prompt-state";
import { TwoStepShield } from "./shield";

type Attempt = { code: string; kind: "app" | "recovery" } | { kind: "passkey" };

const SWITCH_TO: Record<ConfirmMethod, string> = {
	app: "Use your authenticator app",
	passkey: "Use your passkey",
	recovery: "Use a recovery code",
};

/** What this browser can use, best first: a passkey is one tap. */
function usable(methods: readonly ConfirmMethod[]): ConfirmMethod[] {
	const order: ConfirmMethod[] = ["passkey", "app", "recovery"];
	return order.filter(
		(method) =>
			methods.includes(method) && (method !== "passkey" || passkeysSupported())
	);
}

async function sendCheck(attempt: Attempt, action: string | null) {
	const body: ConfirmInput =
		attempt.kind === "passkey"
			? { action, kind: "passkey", response: await answerPasskey() }
			: { action, code: attempt.code, kind: attempt.kind };
	return api.post<ConfirmResult>(`${TWO_STEP_API}/confirm`, body);
}

/** Says how many recovery codes are left after one was used. */
function tellRecoveryLeft({ recoveryLeft }: ConfirmResult) {
	if (recoveryLeft === null) {
		return;
	}
	toast.success(
		recoveryLeft === 1
			? "1 recovery code left. Make new ones in Settings, Security."
			: `${recoveryLeft} recovery codes left. Make new ones in Settings, Security.`
	);
}

/** Codes are paused: how long, and what to do when it was somebody else. */
function Paused({ now, until }: { now: number; until: number }) {
	return (
		<div className="flex flex-col items-center gap-3 text-center">
			<TwoStepShield state="locked" />
			<div className="space-y-1" role="alert">
				<p className="font-display font-extrabold text-2xl uppercase leading-none">
					Too many wrong codes
				</p>
				<p className="text-sm">
					Codes work again in{" "}
					<span className="font-semibold tabular-nums">
						{lockWait(until, now)}
					</span>
					.
				</p>
			</div>
			<p className="text-muted-foreground text-xs">
				Was that not you? Then someone is signed in as you. Sign out the devices
				you do not know in Settings, Sessions, and tell an owner.
			</p>
		</div>
	);
}

/**
 * The check itself: a passkey, the six digits of the authenticator app, or a
 * recovery code. Wrong codes are answered in place; after too many, codes
 * pause for a while and a passkey still works.
 */
export function ConfirmForm({
	action,
	id = "two-step",
	methods,
	onConfirmed,
}: {
	/** The action that asked, for one that asks every time. */
	action: string | null;
	/** Prefix of the field ids. */
	id?: string;
	methods: readonly ConfirmMethod[];
	onConfirmed: () => void;
}) {
	const choices = usable(methods);
	const [picked, setPicked] = useState<ConfirmMethod | null>(null);
	const mode = picked ?? choices[0] ?? "recovery";
	const [code, setCode] = useState("");
	const [failure, setFailure] = useState<CheckFailure | null>(null);
	const [now, setNow] = useState(() => Date.now());
	const inputRef = useRef<HTMLInputElement>(null);
	useEffect(() => {
		const timer = setInterval(() => setNow(Date.now()), 15_000);
		return () => clearInterval(timer);
	}, []);
	const check = useMutation({
		mutationFn: (attempt: Attempt) => sendCheck(attempt, action),
		onError: (refused) => {
			// A refused code empties the boxes: the next one starts clean.
			setCode("");
			setNow(Date.now());
			setFailure(failureOf(refused));
		},
		onSuccess: (result) => {
			tellRecoveryLeft(result);
			onConfirmed();
		},
	});
	const pending = check.isPending || check.isSuccess;
	useEffect(() => {
		if (failure && !pending) {
			inputRef.current?.focus();
		}
	}, [failure, pending]);

	const locked = mode !== "passkey" && isLocked(failure, now);
	const error = failure?.message ?? null;
	return (
		<div className="space-y-4">
			{locked ? <Paused now={now} until={failure?.lockedUntil ?? now} /> : null}
			{mode === "passkey" ? (
				<div className="space-y-3">
					<Button
						autoFocus
						className="h-11 w-full"
						disabled={pending}
						onClick={() => check.mutate({ kind: "passkey" })}
					>
						<KeyRoundIcon />
						{pending ? "Waiting for your passkey…" : "Use your passkey"}
					</Button>
					{error && !pending ? <FieldError>{error}</FieldError> : null}
				</div>
			) : null}
			{mode === "app" && !locked ? (
				<AppCodeForm
					error={error}
					id={`${id}-code`}
					inputRef={inputRef}
					onChange={setCode}
					onSubmit={(value) => check.mutate({ code: value, kind: "app" })}
					pending={pending}
					value={code}
				/>
			) : null}
			{mode === "recovery" && !locked ? (
				<RecoveryCodeForm
					error={error}
					id={`${id}-recovery`}
					onSubmit={(value) => check.mutate({ code: value, kind: "recovery" })}
					pending={pending}
				/>
			) : null}
			<div className="flex flex-wrap gap-x-4 gap-y-2">
				{choices
					.filter((choice) => choice !== mode)
					.map((choice) => (
						<Button
							className="h-auto px-0 py-0 text-muted-foreground text-sm underline"
							disabled={pending}
							key={choice}
							onClick={() => {
								setPicked(choice);
								// A pause stays; a refused code of the other kind does not.
								setFailure(isLocked(failure, now) ? failure : null);
							}}
							variant="link"
						>
							{SWITCH_TO[choice]}
						</Button>
					))}
			</div>
			{mode === "recovery" ? (
				<p className="text-muted-foreground text-xs">
					No codes left? Ask an owner to reset your two-step sign-in.
				</p>
			) : null}
		</div>
	);
}
