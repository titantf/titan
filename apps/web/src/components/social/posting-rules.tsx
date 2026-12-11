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
import type { LucideIcon } from "lucide-react";
import {
	EyeOffIcon,
	HeartHandshakeIcon,
	MegaphoneOffIcon,
	Repeat2Icon,
} from "lucide-react";
import Link from "next/link";
import { useRef } from "react";
import type { PostingRuleId } from "./posting-rules-key";
import { POSTING_RULES } from "./posting-rules-key";

const RULE_ICONS: Record<PostingRuleId, LucideIcon> = {
	ads: MegaphoneOffIcon,
	nice: HeartHandshakeIcon,
	nsfw: EyeOffIcon,
	spam: Repeat2Icon,
};

/**
 * The posting rules, shown before a post about once a week: one "Agree and
 * post" button. A chunk of its own, loaded by the composer when it is first
 * needed; the composer remembers the answer.
 */
export function PostingRulesDialog({
	onAccept,
	onOpenChange,
	open,
	pending,
}: {
	onAccept: () => void;
	onOpenChange: (open: boolean) => void;
	open: boolean;
	pending: boolean;
}) {
	const agreeRef = useRef<HTMLButtonElement>(null);
	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent initialFocus={agreeRef}>
				<DialogHeader>
					<DialogTitle>Posting rules</DialogTitle>
					<DialogDescription>
						A quick reminder before you post. We only ask about once a week.
					</DialogDescription>
				</DialogHeader>
				<ul className="space-y-3">
					{POSTING_RULES.map((rule) => {
						const Icon = RULE_ICONS[rule.id];
						return (
							<li className="flex items-center gap-3" key={rule.id}>
								<span className="bg-brand/15 text-brand-text flex size-9 shrink-0 items-center justify-center rounded-lg">
									<Icon aria-hidden className="size-4.5" />
								</span>
								<span className="min-w-0">
									<span className="block font-medium">{rule.title}</span>
									<span className="text-muted-foreground block text-xs">
										{rule.detail}
									</span>
								</span>
							</li>
						);
					})}
				</ul>
				<p className="text-muted-foreground text-xs">
					Breaking them can get you muted or banned.{" "}
					<Link
						className="hover:text-foreground whitespace-nowrap underline underline-offset-3"
						href="/rules"
						target="_blank"
					>
						Read the full rules
					</Link>
				</p>
				<DialogFooter>
					<Button
						className="rounded-full"
						onClick={() => onOpenChange(false)}
						variant="ghost"
					>
						Cancel
					</Button>
					<Button
						className="bg-brand text-brand-foreground hover:bg-brand/90 rounded-full px-5 font-bold"
						disabled={pending}
						onClick={() => {
							onOpenChange(false);
							onAccept();
						}}
						ref={agreeRef}
					>
						Agree and post
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
