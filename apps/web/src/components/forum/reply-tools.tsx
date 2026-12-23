"use client";

import type { ForumReplySort } from "@hype/contracts/forum";
import { Button } from "@hype/ui/components/button";
import { OptionSelect } from "@hype/ui/components/option-select";
import { cn } from "@hype/ui/lib/utils";
import { ArrowDownToLineIcon } from "lucide-react";
import Link from "next/link";
import { useListUrl } from "@/components/site/list-url";
import { TAP_AREA } from "@/lib/tap-area";
import { replyHref } from "./reply-href";
import { DEFAULT_REPLY_SORT, REPLY_SORT_OPTIONS } from "./reply-sort";

const JUMP_LABEL = (
	<>
		<ArrowDownToLineIcon data-icon="inline-start" />
		Jump to latest
	</>
);

/** Beside "N replies": to the newest one, and their order (#1237). */
export function ReplyTools({
	latestId,
	loaded,
	onJump,
	sort,
	threadId,
}: {
	/** The newest reply; null: no button. */
	latestId: string | null;
	/** It is in the list: `onJump` scrolls to it. Else its own page opens. */
	loaded: boolean;
	onJump: (id: string) => void;
	sort: ForumReplySort;
	threadId: string;
}) {
	const { pending, update } = useListUrl();
	return (
		<>
			{latestId && loaded ? (
				<Button
					className={TAP_AREA}
					onClick={() => onJump(latestId)}
					size="sm"
					type="button"
					variant="ghost"
				>
					{JUMP_LABEL}
				</Button>
			) : null}
			{latestId && !loaded ? (
				<Button
					className={TAP_AREA}
					nativeButton={false}
					render={<Link href={replyHref(threadId, latestId)} />}
					size="sm"
					variant="ghost"
				>
					{JUMP_LABEL}
				</Button>
			) : null}
			<OptionSelect
				aria-busy={pending}
				aria-label="Sort replies"
				className={cn("w-28", TAP_AREA)}
				onValueChange={(next) =>
					update({ sort: next === DEFAULT_REPLY_SORT ? null : next })
				}
				options={REPLY_SORT_OPTIONS}
				value={sort}
			/>
		</>
	);
}
