"use client";

import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { Input } from "@hype/ui/components/input";
import { TicketIcon } from "lucide-react";
import { type FormEvent, useState } from "react";

import { EXTERNAL_LINKS } from "@/lib/external-links";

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
						Enter it here to unlock the event's campaign.
					</DialogDescription>
				</DialogHeader>
				<form className="flex gap-2" onSubmit={submit}>
					<Input
						aria-label="Event code"
						autoComplete="off"
						className="text-center uppercase tracking-widest"
						maxLength={64}
						onChange={(e) => setCode(e.target.value)}
						placeholder="CODE"
						value={code}
					/>
					<Button disabled={pending} type="submit">
						<TicketIcon /> Redeem
					</Button>
				</form>
				<p className="text-muted-foreground text-xs">
					No code? Moderators hand them out at their events, for a limited time.{" "}
					<a
						className="underline underline-offset-4 hover:text-foreground"
						href={EXTERNAL_LINKS.steamGroup}
						rel="noopener noreferrer"
						target="_blank"
					>
						Join the Steam group
					</a>{" "}
					to hear when one is on.
				</p>
			</DialogContent>
		</Dialog>
	);
}
