"use client";

import {
	SETUP_EMAIL_MINUTES,
	type SetupEmail,
	type TwoStepStatus,
} from "@hype/contracts/two-step";
import { Button, buttonVariants } from "@hype/ui/components/button";
import { FieldError } from "@hype/ui/components/field";
import { KeyRoundIcon, MailIcon, SmartphoneIcon } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";

import { useNow } from "@/hooks/use-now";
import { errorMessage } from "@/lib/api-client";
import { steamSignInUrl } from "@/lib/steam-sign-in";

import { RecoveryCodeForm } from "./code-forms";
import { passkeysSupported } from "./passkey-browser";
import { formatRecoveryCode, isRecoveryCode } from "./recovery-codes";
import type { MethodSetup } from "./use-method-setup";
import { useEmailCode, useSendEmailCode } from "./use-two-step";

const LINK_CODE = /^#code=([A-Za-z0-9-]+)$/;

/**
 * The code of the link in the setup email. It rides behind the "#", which no
 * server sees, and leaves the address bar and the history at once.
 */
function useLinkCode(): string | null {
	const [code, setCode] = useState<string | null>(null);
	useEffect(() => {
		const typed = LINK_CODE.exec(window.location.hash)?.[1];
		if (typed) {
			const { pathname, search } = window.location;
			window.history.replaceState(null, "", `${pathname}${search}`);
			const formatted = formatRecoveryCode(typed);
			setCode(isRecoveryCode(formatted) ? formatted : null);
		}
	}, []);
	return code;
}

/** One stage: where it stands, what it is, and what to press. */
function Stage({
	children,
	step,
	steps,
	text,
	title,
}: {
	children: ReactNode;
	step: number;
	steps: number;
	text: ReactNode;
	title: string;
}) {
	return (
		<section aria-label={title} className="max-w-md space-y-3">
			<div className="space-y-1">
				<p className="text-muted-foreground text-xs tabular-nums">
					Step {step} of {steps}
				</p>
				<h3 className="font-semibold text-base leading-tight">{title}</h3>
				<p className="text-muted-foreground text-sm">{text}</p>
			</div>
			{children}
		</section>
	);
}

function SteamButton({ back }: { back: string }) {
	return (
		<a
			className={buttonVariants({ className: "h-11 w-full sm:w-auto" })}
			href={steamSignInUrl(back)}
		>
			Sign in with Steam again
		</a>
	);
}

/** Another mail: every two minutes, and only soon after the Steam sign-in. */
function SendAgain({
	back,
	email,
	fresh,
	onSend,
	pending,
}: {
	back: string;
	email: SetupEmail;
	fresh: boolean;
	onSend: () => void;
	pending: boolean;
}) {
	const now = useNow();
	const wait = email.canSendAt
		? Math.ceil((new Date(email.canSendAt).getTime() - now) / 1000)
		: 0;
	if (wait > 0) {
		return (
			<p className="text-muted-foreground text-sm tabular-nums">
				No mail? Look in your spam folder. You can ask for a new code in {wait}{" "}
				{wait === 1 ? "second" : "seconds"}.
			</p>
		);
	}
	return fresh ? (
		<Button disabled={pending} onClick={onSend} size="sm" variant="outline">
			{pending ? "Sending…" : "Send a new code"}
		</Button>
	) : (
		<p className="text-muted-foreground text-sm">
			Need a new code?{" "}
			<a className="text-foreground underline" href={steamSignInUrl(back)}>
				Sign in with Steam again
			</a>{" "}
			first.
		</p>
	);
}

/** The one-time code from the account's own email. */
function EmailStage({
	back,
	email,
	fresh,
	linkCode,
	onSend,
}: {
	back: string;
	email: SetupEmail;
	fresh: boolean;
	linkCode: string | null;
	/** Before a mail goes out: its link opens a new tab. */
	onSend: () => void;
}) {
	const send = useSendEmailCode();
	const use = useEmailCode();
	const ask = () => {
		onSend();
		use.reset();
		send.mutate();
	};
	const failed = send.error ? (
		<FieldError>{errorMessage(send.error)}</FieldError>
	) : null;
	if (email.state !== "sent") {
		return (
			<Stage
				step={2}
				steps={3}
				text={
					linkCode
						? `The code from that link works only in the browser that asked for it. Go back there, or send a new one to ${email.address} here.`
						: `We send a one-time code to ${email.address}. It shows that your email is yours too, not only your Steam account.`
				}
				title="Confirm your email"
			>
				<Button
					className="h-11 w-full sm:w-auto"
					disabled={send.isPending}
					onClick={ask}
				>
					<MailIcon />
					{send.isPending ? "Sending…" : "Send the code"}
				</Button>
				{failed}
			</Stage>
		);
	}
	return (
		<Stage
			step={2}
			steps={3}
			text={`We sent it to ${email.address}. Type it here, or open the link in the mail in this browser. It works once, for ${SETUP_EMAIL_MINUTES} minutes.`}
			title="Enter the code from your email"
		>
			<RecoveryCodeForm
				action="Continue"
				error={use.error ? errorMessage(use.error) : null}
				hint="Capital or small letters both work."
				id="two-step-email-code"
				initial={linkCode ?? ""}
				// The link's code fills the field when it opens this page.
				key={linkCode}
				label="Code from the email"
				missing="Enter the full code from the mail: 10 letters and digits."
				onSubmit={(code) => use.mutate(code)}
				pending={use.isPending}
			/>
			<SendAgain
				back={back}
				email={email}
				fresh={fresh}
				onSend={ask}
				pending={send.isPending}
			/>
			{failed}
		</Stage>
	);
}

/**
 * The way to a first second step: a new Steam sign-in, the code from the
 * account's email when it has one, then an authenticator app or a passkey.
 */
export function FirstMethod({
	back,
	method,
	onSend,
	status,
}: {
	/** Where Steam sign-in comes back to: this page. */
	back: string;
	method: MethodSetup;
	onSend: () => void;
	status: TwoStepStatus;
}) {
	const linkCode = useLinkCode();
	const { email, freshSignIn } = status;
	const steps = email ? 3 : 2;
	if (email?.state !== "done" && email?.state !== "sent" && !freshSignIn) {
		return (
			<Stage
				step={1}
				steps={steps}
				text="First show that this is still you. Then you have 10 minutes for the next step."
				title="Sign in with Steam again"
			>
				<SteamButton back={back} />
			</Stage>
		);
	}
	if (email && email.state !== "done") {
		return (
			<EmailStage
				back={back}
				email={email}
				fresh={freshSignIn}
				linkCode={linkCode}
				onSend={onSend}
			/>
		);
	}
	return (
		<Stage
			step={steps}
			steps={steps}
			text={
				passkeysSupported()
					? "An authenticator app shows a 6-digit code on your phone. A passkey is your fingerprint, face or device PIN. Pick one; you can add the other later."
					: "An authenticator app shows a 6-digit code on your phone."
			}
			title="Choose your second step"
		>
			<div className="flex flex-col gap-2 sm:flex-row">
				<Button
					className="h-11"
					disabled={method.busy}
					onClick={method.startApp}
				>
					<SmartphoneIcon />
					Use an authenticator app
				</Button>
				{passkeysSupported() ? (
					<Button
						className="h-11"
						disabled={method.busy}
						onClick={() => method.addPasskey()}
						variant="outline"
					>
						<KeyRoundIcon />
						{method.addingPasskey
							? "Waiting for your device…"
							: "Use a passkey"}
					</Button>
				) : null}
			</div>
		</Stage>
	);
}
