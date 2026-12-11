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
import { formatDate } from "@/lib/format";
import { toast } from "@/lib/toast";

import { backupCodesClipboard, backupCodesFile } from "./backup-codes";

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
 * The backup codes, shown once: after the first code turned two-step
 * verification on, and after "Make new codes". The player copies or
 * downloads them and has to say "I saved them" before the page moves on.
 */
export function BackupCodesCard({
	codes,
	accountName,
	replaced,
	now,
	onDone,
}: {
	codes: readonly string[];
	accountName: string;
	/** These replace an older set (which stopped working). */
	replaced: boolean;
	now: number;
	onDone: () => void;
}) {
	const [saved, setSaved] = useState(false);
	const [missing, setMissing] = useState(false);
	const { copied, copy } = useCopied();
	return (
		<section
			aria-labelledby="backup-codes-title"
			className="space-y-4 rounded-xl bg-card p-4 sm:p-5"
		>
			<div className="space-y-1">
				<p className="text-muted-foreground text-xs">
					{replaced
						? "Your old backup codes stopped working"
						: "Part 2 of 2 · Two-step verification is on"}
				</p>
				<h2
					className="font-display font-extrabold text-2xl uppercase leading-none"
					id="backup-codes-title"
				>
					Save your backup codes
				</h2>
				<p className="max-w-prose pt-1 text-muted-foreground text-sm">
					When you cannot use your phone, one of these gets you in. Each code
					works once. We show them only now, so keep them somewhere safe that is
					not this device: a password manager, or on paper.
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
						if (await copy(backupCodesClipboard(codes))) {
							toast.success("Backup codes copied");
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
							"titan-backup-codes.txt",
							backupCodesFile({
								account: accountName,
								codes,
								madeOn: formatDate(now),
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
						aria-describedby={missing ? "backup-codes-missing" : undefined}
						aria-invalid={missing || undefined}
						checked={saved}
						className="mt-0.5"
						id="backup-codes-saved"
						onCheckedChange={(value) => {
							setSaved(Boolean(value));
							setMissing(false);
						}}
					/>
					I saved these codes somewhere safe
				</Label>
				{missing ? (
					<FieldError id="backup-codes-missing">
						Tick the box first. These codes are not shown again.
					</FieldError>
				) : null}
				<Button
					onClick={() => {
						if (saved) {
							onDone();
						} else {
							setMissing(true);
							document.getElementById("backup-codes-saved")?.focus();
						}
					}}
				>
					Done
				</Button>
			</div>
		</section>
	);
}
