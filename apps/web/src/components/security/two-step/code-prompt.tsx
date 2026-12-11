"use client";

import { Button } from "@hype/ui/components/button";
import { Checkbox } from "@hype/ui/components/checkbox";
import { Label } from "@hype/ui/components/label";
import { useEffect, useRef, useState } from "react";

import { AppCodeForm, BackupCodeForm } from "./code-forms";
import type { RecoveryActions } from "./lost-phone";
import { LostPhone } from "./lost-phone";
import {
	failureMessage,
	lockWait,
	promptStage,
	REMEMBER_DAYS,
} from "./prompt-state";
import { TwoStepShield } from "./shield";
import type { VerifyFailure, VerifyRequest } from "./types";

/** `start` moved on by the time passed since mount (refreshed every 15 s). */
export function useClock(start: number): number {
	const [now, setNow] = useState(start);
	useEffect(() => {
		const mounted = Date.now();
		const timer = setInterval(
			() => setNow(start + (Date.now() - mounted)),
			15_000
		);
		return () => clearInterval(timer);
	}, [start]);
	return now;
}

export interface CodePromptProps {
	/** "sign-in" offers "Remember this device"; "action" is a protected action. */
	context: "sign-in" | "action";
	/** The server's answer to the last code, or null. */
	failure: VerifyFailure | null;
	/** Prefix of the field ids (two prompts never share a page, but be safe). */
	id?: string;
	/** The clock the page was drawn with (ms). */
	now: number;
	/** Sign-in only: start again with Steam after the step ran out. */
	onRestart?: () => void;
	onVerify: (request: VerifyRequest) => void;
	pending: boolean;
	recovery: RecoveryActions;
}

const LINK = "h-auto px-0 py-0 text-muted-foreground text-sm underline";

/**
 * The code prompt, used as the sign-in step and inside the dialog before a
 * protected action: six boxes that send the code by themselves, a backup code
 * instead, "Lost your phone?", and the wrong-code, locked and ran-out states.
 */
export function CodePrompt({
	context,
	failure,
	id = "two-step",
	now,
	onRestart,
	onVerify,
	pending,
	recovery,
}: CodePromptProps) {
	const clock = useClock(now);
	const [mode, setMode] = useState<"app" | "backup" | "lost">("app");
	const [code, setCode] = useState("");
	const [remember, setRemember] = useState(false);
	const [seen, setSeen] = useState(failure);
	const inputRef = useRef<HTMLInputElement>(null);
	if (failure !== seen) {
		// A refused code empties the boxes: the next one starts clean.
		setSeen(failure);
		setCode("");
	}
	useEffect(() => {
		if (failure) {
			inputRef.current?.focus();
		}
	}, [failure]);

	const stage = promptStage(failure, clock);
	const send = (kind: VerifyRequest["kind"], value: string) =>
		onVerify({
			code: value,
			kind,
			rememberDevice: context === "sign-in" && remember,
		});

	if (mode === "lost") {
		return (
			<LostPhone
				context={context}
				now={clock}
				onBack={() => setMode("app")}
				onUseBackup={() => setMode("backup")}
				recovery={recovery}
			/>
		);
	}
	if (stage === "expired") {
		return (
			<div className="space-y-3 text-center" role="alert">
				<p className="font-semibold text-base">This sign-in step ran out</p>
				<p className="text-muted-foreground text-sm">
					It took too long or had too many wrong codes. Nothing on your account
					was changed. Start again with Steam.
				</p>
				{onRestart ? (
					<Button className="w-full" onClick={onRestart}>
						Sign in with Steam again
					</Button>
				) : null}
			</div>
		);
	}
	if (stage === "locked") {
		return (
			<div className="flex flex-col items-center gap-3 text-center">
				<TwoStepShield state="locked" />
				<div className="space-y-1" role="alert">
					<p className="font-display font-extrabold text-2xl uppercase leading-none">
						Too many wrong codes
					</p>
					<p className="text-sm">
						Try again in{" "}
						<span className="font-semibold tabular-nums">
							{lockWait(failure?.lockedUntil, clock)}
						</span>
						. Backup codes are paused for the same time.
					</p>
				</div>
				<p className="text-muted-foreground text-xs">
					{context === "sign-in"
						? "Was that not you? Then someone has your Steam login. Change your Steam password now."
						: "Was that not you? Then someone else is using your account. Sign out the devices you do not know in Settings, Sessions."}
				</p>
				<Button
					className={LINK}
					onClick={() => setMode("lost")}
					type="button"
					variant="link"
				>
					Lost your phone?
				</Button>
			</div>
		);
	}
	// A refused app code says nothing under the backup field, and the reverse.
	const wanted = mode === "app" ? "INVALID_CODE" : "INVALID_BACKUP_CODE";
	const error = failure?.code === wanted ? failureMessage(failure) : null;
	return (
		<div className="space-y-4">
			{mode === "app" ? (
				<AppCodeForm
					error={error}
					id={`${id}-code`}
					inputRef={inputRef}
					onChange={setCode}
					onSubmit={(value) => send("totp", value)}
					pending={pending}
					value={code}
				/>
			) : (
				<BackupCodeForm
					error={error}
					id={`${id}-backup`}
					onSubmit={(value) => send("backup", value)}
					pending={pending}
				/>
			)}
			{context === "sign-in" ? (
				<Label className="flex items-start gap-2 font-normal leading-snug">
					<Checkbox
						checked={remember}
						className="mt-0.5"
						onCheckedChange={(value) => setRemember(Boolean(value))}
					/>
					<span>
						Remember this device for {REMEMBER_DAYS} days
						<span className="block text-muted-foreground text-xs">
							Only on a device that is yours. Trades and withdrawals still ask
							for a code.
						</span>
					</span>
				</Label>
			) : null}
			<div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
				<Button
					className={LINK}
					onClick={() => setMode(mode === "app" ? "backup" : "app")}
					type="button"
					variant="link"
				>
					{mode === "app"
						? "Use a backup code instead"
						: "Use the authenticator app instead"}
				</Button>
				<Button
					className={LINK}
					onClick={() => setMode("lost")}
					type="button"
					variant="link"
				>
					Lost your phone?
				</Button>
			</div>
		</div>
	);
}
