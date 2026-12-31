"use client";

import type { BanAppealMessage } from "@hype/contracts/ban-appeal";
import { Badge } from "@hype/ui/components/badge";
import { Button } from "@hype/ui/components/button";
import { useState } from "react";

import { StaffTime } from "@/components/admin/kit/staff-time";
import { Fold } from "@/components/core/fold";
import { PostBody } from "@/components/social/photo-stack/post-body";

/** The last messages of a long conversation that always show. */
const LATEST = 3;

function Message({ message }: { message: BanAppealMessage }) {
	return (
		<li className="grid min-w-0 gap-2 rounded-xl bg-tint p-3">
			<div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
				<p className="flex min-w-0 items-center gap-2 font-medium text-sm">
					<span className="truncate">{message.author}</span>
					{message.staff ? <Badge variant="secondary">Staff</Badge> : null}
				</p>
				<StaffTime
					className="text-muted-foreground text-xs"
					date={message.createdAt}
					line
					relative={false}
				/>
			</div>
			<Fold>
				<PostBody html={message.html} />
			</Fold>
		</li>
	);
}

/**
 * What the player and staff wrote, oldest first. Of a long conversation the
 * appeal itself and the last messages show; a button opens the rest.
 */
export function AppealMessages({
	messages,
}: {
	messages: readonly BanAppealMessage[];
}) {
	const [all, setAll] = useState(false);
	const hidden = messages.slice(1, -LATEST);
	const cut = !all && hidden.length > 1;
	const [first, ...rest] = messages;
	return (
		<ol className="grid gap-3">
			{first ? <Message message={first} /> : null}
			{cut ? (
				<li>
					<Button
						className="h-11 w-fit sm:h-8"
						onClick={() => setAll(true)}
						variant="outline"
					>
						Show {hidden.length} more messages
					</Button>
				</li>
			) : null}
			{(cut ? rest.slice(-LATEST) : rest).map((message) => (
				<Message key={message.id} message={message} />
			))}
		</ol>
	);
}
