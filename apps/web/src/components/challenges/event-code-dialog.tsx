"use client";

import { Button, buttonVariants } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { Input } from "@hype/ui/components/input";
import { TicketIcon } from "lucide-react";
import type { FormEvent } from "react";
import { useState } from "react";

import { EXTERNAL_LINKS } from "@/lib/legacy-redirects";

export function EventCodeDialog({
	open,
	onOpenChange,
	onRedeem,
	pending,
}: {
	onOpenChange: (open: boolean) => void;
	onRedeem: (code: string) => void;
	open: boolean;
	pending: boolean;
}) {
	const [code, setCode] = useState("");
	const submit = (event: FormEvent) => {
		event.preventDefault();
		onRedeem(code);
	};
	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent className="sm:max-w-md">
				<DialogHeader>
					<DialogTitle>Have an event code?</DialogTitle>
					<DialogDescription>
						Enter it here to unlock the event's challenges.
					</DialogDescription>
				</DialogHeader>
				<form className="flex gap-2" onSubmit={submit}>
					<Input
						aria-label="Event code"
						autoComplete="off"
						className="text-center font-mono uppercase tracking-widest"
						maxLength={64}
						onChange={(e) => setCode(e.target.value)}
						placeholder="CODE"
						value={code}
					/>
					<Button disabled={pending} type="submit">
						<TicketIcon /> Redeem
					</Button>
				</form>
			</DialogContent>
		</Dialog>
	);
}

export function NoEventCodeDialog({
	open,
	onOpenChange,
}: {
	onOpenChange: (open: boolean) => void;
	open: boolean;
}) {
	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent className="sm:max-w-md">
				<DialogHeader>
					<DialogTitle>No event code?</DialogTitle>
					<DialogDescription>
						Event codes will only appear for a limited period of time when
						moderators host events. Join our Steam group to get notified through
						Steam when an event is live.
					</DialogDescription>
				</DialogHeader>
				<a
					className={buttonVariants({ variant: "outline" })}
					href={EXTERNAL_LINKS.steamGroup}
					rel="noopener noreferrer"
					target="_blank"
				>
					Join the Steam group
				</a>
			</DialogContent>
		</Dialog>
	);
}
