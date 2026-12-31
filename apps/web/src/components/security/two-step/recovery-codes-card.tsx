"use client";

import { Button } from "@hype/ui/components/button";
import { Checkbox } from "@hype/ui/components/checkbox";
import { FieldError } from "@hype/ui/components/field";
import { Label } from "@hype/ui/components/label";
import { DownloadIcon } from "lucide-react";
import { useState } from "react";
import {
	CopyCheckIcon,
	useCopied,
} from "@/components/core/micro/copy-check-icon";
import { useLeaveWarning } from "@/hooks/use-leave-warning";
import { formatDate } from "@/lib/format";
import { toast } from "@/lib/toast";

import { recoveryCodesClipboard, recoveryCodesFile } from "./recovery-codes";

/** Hand the text to the browser as a file download. */
function downloadText(name: string, text: string) {
	const url = URL.createObjectURL(
		new Blob([text], { type: "text/plain;charset=utf-8" })
	);
	const link = document.createElement("a");
	link.href = url;
	link.download = name;
	link.click();
	URL.revokeObjectURL(url);
}

/**
 * The recovery codes, shown once: after the first method was set up, and
 * after "Make new codes". The person copies or downloads them and has to say
 * "I saved them" before the page moves on.
 */
export function RecoveryCodesCard({
	codes,
	accountName,
	doneLabel = "Done",
	replaced,
	onDone,
}: {
	codes: readonly string[];
	accountName: string;
	doneLabel?: string;
	/** These replace an older set (which stopped working). */
	replaced: boolean;
	onDone: () => void;
}) {
	const [saved, setSaved] = useState(false);
	const [missing, setMissing] = useState(false);
	const { copied, copy } = useCopied();
	useLeaveWarning(!saved);
	return (
		<section
			aria-labelledby="recovery-codes-title"
			className="space-y-4 rounded-xl bg-card p-4 sm:p-5"
		>
			<div className="space-y-1">
				<p className="text-muted-foreground text-xs">
					{replaced
						? "Your old recovery codes stopped working"
						: "Last step · Two-step sign-in is on"}
				</p>
				<h2
					className="font-display font-extrabold text-2xl uppercase leading-none"
					id="recovery-codes-title"
				>
					Save your recovery codes
				</h2>
				<p className="max-w-prose pt-1 text-muted-foreground text-sm">
					When you cannot use your phone or passkey, one of these gets you in.
					Each code works once. We show them only now, so keep them somewhere
					safe that is not this device: a password manager, or on paper.
				</p>
			</div>
			<ol className="grid grid-cols-1 gap-2 sm:grid-cols-2" translate="no">
				{codes.map((code, i) => (
					<li
						className="flex items-baseline gap-2 rounded-lg bg-tint px-3 py-2"
						key={code}
					>
						<span className="w-4 shrink-0 text-right text-muted-foreground text-xs tabular-nums">
							{i + 1}
						</span>
						<span className="select-all whitespace-nowrap font-display font-extrabold text-xl tabular-nums tracking-wide">
							{code}
						</span>
					</li>
				))}
			</ol>
			<div className="flex flex-wrap gap-2">
				<Button
					onClick={async () => {
						if (await copy(recoveryCodesClipboard(codes))) {
							toast.success("Recovery codes copied");
						} else {
							toast.error("Could not copy");
						}
					}}
					variant="outline"
				>
					<CopyCheckIcon copied={copied} />
					{copied ? "Copied" : "Copy all"}
				</Button>
				<Button
					onClick={() =>
						downloadText(
							"titan-recovery-codes.txt",
							recoveryCodesFile({
								account: accountName,
								codes,
								madeOn: formatDate(new Date()),
							})
						)
					}
					variant="outline"
				>
					<DownloadIcon />
					Download as text
				</Button>
			</div>
			<div className="space-y-2 border-border border-t pt-4">
				<Label className="flex items-start gap-2 font-normal leading-snug">
					<Checkbox
						aria-describedby={missing ? "recovery-codes-missing" : undefined}
						aria-invalid={missing || undefined}
						checked={saved}
						className="mt-0.5"
						id="recovery-codes-saved"
						onCheckedChange={(value) => {
							setSaved(Boolean(value));
							setMissing(false);
						}}
					/>
					I saved these codes somewhere safe
				</Label>
				{missing ? (
					<FieldError id="recovery-codes-missing">
						Tick the box first. These codes are not shown again.
					</FieldError>
				) : null}
				<Button
					onClick={() => {
						if (saved) {
							onDone();
						} else {
							setMissing(true);
							document.getElementById("recovery-codes-saved")?.focus();
						}
					}}
				>
					{doneLabel}
				</Button>
			</div>
		</section>
	);
}
