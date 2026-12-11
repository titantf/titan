"use client";

import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { Label } from "@hype/ui/components/label";
import { NativeSelect } from "@hype/ui/components/native-select";
import { Switch } from "@hype/ui/components/switch";
import { Textarea } from "@hype/ui/components/textarea";
import { useState } from "react";

import { BAN_DAYS, REASON_LABEL, REMOVE_REASONS } from "./moderation-logic";
import type { ModAction, ReportReason } from "./types";

const NOTE_MAX = 500;

interface Props {
	/** How many items (remove) or authors (warn, ban) the action covers. */
	count: number;
	onConfirm: (action: ModAction) => void;
	onOpenChange: (open: boolean) => void;
	open: boolean;
}

/** Remove with a reason, a note for the log and the author, and a notify switch. */
export function RemoveDialog({
	count,
	defaultReason,
	onConfirm,
	onOpenChange,
	open,
}: Props & { defaultReason: ReportReason }) {
	const [reason, setReason] = useState<ReportReason>(defaultReason);
	const [note, setNote] = useState("");
	const [notify, setNotify] = useState(true);
	return (
		<Dialog
			onOpenChange={(next) => {
				if (next) {
					setReason(defaultReason);
					setNote("");
				}
				onOpenChange(next);
			}}
			open={open}
		>
			<DialogContent>
				<DialogHeader>
					<DialogTitle>
						{count > 1 ? `Remove ${count} items` : "Remove this item"}
					</DialogTitle>
					<DialogDescription>
						Removed content is hidden from everyone but staff and can be
						restored from the Removed tab. Open reports are closed.
					</DialogDescription>
				</DialogHeader>
				<div className="grid gap-4">
					<div className="grid gap-1.5">
						<Label htmlFor="mod-remove-reason">Reason</Label>
						<NativeSelect
							id="mod-remove-reason"
							onChange={(e) => setReason(e.target.value as ReportReason)}
							value={reason}
						>
							{REMOVE_REASONS.map((r) => (
								<option key={r} value={r}>
									{REASON_LABEL[r]}
								</option>
							))}
						</NativeSelect>
					</div>
					<div className="grid gap-1.5">
						<Label htmlFor="mod-remove-note">Note (optional)</Label>
						<Textarea
							id="mod-remove-note"
							maxLength={NOTE_MAX}
							onChange={(e) => setNote(e.target.value)}
							placeholder="Saved in the log. The author sees it if you notify them."
							rows={3}
							value={note}
						/>
					</div>
					<div className="flex items-center justify-between gap-3 rounded-lg bg-muted/60 px-3 py-2.5">
						<Label htmlFor="mod-remove-notify">
							Tell the author why it was removed
						</Label>
						<Switch
							checked={notify}
							id="mod-remove-notify"
							onCheckedChange={setNotify}
						/>
					</div>
				</div>
				<DialogFooter>
					<Button onClick={() => onOpenChange(false)} variant="outline">
						Cancel
					</Button>
					<Button
						onClick={() => {
							onConfirm({ note: note.trim(), notify, reason, type: "remove" });
							onOpenChange(false);
						}}
						variant="destructive"
					>
						Remove
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}

/** A written warning the author sees as a notification. */
export function WarnDialog({ count, onConfirm, onOpenChange, open }: Props) {
	const [message, setMessage] = useState("");
	const ok = message.trim().length >= 3;
	return (
		<Dialog
			onOpenChange={(next) => {
				if (next) {
					setMessage("");
				}
				onOpenChange(next);
			}}
			open={open}
		>
			<DialogContent>
				<DialogHeader>
					<DialogTitle>
						{count > 1 ? `Warn ${count} authors` : "Warn the author"}
					</DialogTitle>
					<DialogDescription>
						They get a notification with your message. Warnings count on their
						record.
					</DialogDescription>
				</DialogHeader>
				<Textarea
					aria-label="Warning message"
					maxLength={NOTE_MAX}
					onChange={(e) => setMessage(e.target.value)}
					placeholder="Keep it civil in the forum. Next time the post comes down."
					rows={4}
					value={message}
				/>
				<DialogFooter>
					<Button onClick={() => onOpenChange(false)} variant="outline">
						Cancel
					</Button>
					<Button
						disabled={!ok}
						onClick={() => {
							onConfirm({ message: message.trim(), type: "warn" });
							onOpenChange(false);
						}}
					>
						Send warning
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}

/** Site ban (same rules as Users → Ban): signs the author out everywhere. */
export function BanDialog({ count, onConfirm, onOpenChange, open }: Props) {
	const [reason, setReason] = useState("");
	const [days, setDays] = useState(7);
	const ok = reason.trim().length >= 3;
	return (
		<Dialog
			onOpenChange={(next) => {
				if (next) {
					setReason("");
					setDays(7);
				}
				onOpenChange(next);
			}}
			open={open}
		>
			<DialogContent>
				<DialogHeader>
					<DialogTitle>
						{count > 1 ? `Ban ${count} authors` : "Ban the author"}
					</DialogTitle>
					<DialogDescription>
						Banned players are signed out everywhere and cannot sign in or post
						until the ban ends. Their content stays as it is.
					</DialogDescription>
				</DialogHeader>
				<div className="grid gap-4">
					<div className="grid gap-1.5">
						<Label htmlFor="mod-ban-reason">Reason</Label>
						<Textarea
							id="mod-ban-reason"
							maxLength={NOTE_MAX}
							onChange={(e) => setReason(e.target.value)}
							rows={3}
							value={reason}
						/>
					</div>
					<div className="grid gap-1.5">
						<Label htmlFor="mod-ban-days">Length</Label>
						<NativeSelect
							id="mod-ban-days"
							onChange={(e) => setDays(Number(e.target.value))}
							value={days}
						>
							{BAN_DAYS.map((b) => (
								<option key={b.days} value={b.days}>
									{b.label}
								</option>
							))}
						</NativeSelect>
					</div>
				</div>
				<DialogFooter>
					<Button onClick={() => onOpenChange(false)} variant="outline">
						Cancel
					</Button>
					<Button
						disabled={!ok}
						onClick={() => {
							onConfirm({ days, reason: reason.trim(), type: "ban" });
							onOpenChange(false);
						}}
						variant="destructive"
					>
						Ban
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
