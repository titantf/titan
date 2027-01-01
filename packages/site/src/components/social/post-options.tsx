"use client";

import type {
	PostOptionsResponse,
	ReplyAudience,
} from "@hype/contracts/social";
import { BottomSheet, SheetBody } from "@hype/ui/components/bottom-sheet";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import {
	Popover,
	PopoverContent,
	PopoverTrigger,
} from "@hype/ui/components/popover";
import { Switch } from "@hype/ui/components/switch";
import { useIsMobile } from "@hype/ui/hooks/use-mobile";
import { cn } from "@hype/ui/lib/utils";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CheckIcon, SlidersHorizontalIcon } from "lucide-react";
import { type KeyboardEvent, useId, useState } from "react";
import { api } from "@/lib/api-client";
import { toast } from "@/lib/toast";
import { errorToast } from "./feedback";
import { useViewerGuild } from "./guild-feed";
import { readOptionsAgain } from "./post-edits";
import {
	type AudienceChoice,
	type ReplySettings,
	replyChoices,
} from "./post-options-model";
import type { FeedPost } from "./types";

/** The composer's button text: who can reply, at a glance. */
const SUMMARY: Record<ReplyAudience, string> = {
	anyone: "Anyone can reply",
	followers: "Followers can reply",
	following: "Profiles you follow can reply",
	friends: "Friends can reply",
	guild: "Guild can reply",
	mentioned: "Mentioned can reply",
};

export {
	type AudienceChoice,
	DEFAULT_REPLY_SETTINGS,
	type ReplySettings,
} from "./post-options-model";

const ARROW_STEP: Record<string, number> = {
	ArrowDown: 1,
	ArrowLeft: -1,
	ArrowRight: 1,
	ArrowUp: -1,
};

function CheckList<T extends string>({
	label,
	onChange,
	options,
	value,
}: {
	label: string;
	onChange: (next: T) => void;
	options: readonly { label: string; value: T }[];
	value: T;
}) {
	const id = useId();
	// Arrow keys move the pick, as in any radio group; Tab enters at the pick.
	const step = (event: KeyboardEvent<HTMLDivElement>) => {
		const move = ARROW_STEP[event.key];
		if (!move) {
			return;
		}
		event.preventDefault();
		const at = options.findIndex((o) => o.value === value);
		const next = options[(at + move + options.length) % options.length];
		if (next) {
			onChange(next.value);
			event.currentTarget
				.querySelector<HTMLElement>(`[data-value="${next.value}"]`)
				?.focus();
		}
	};
	return (
		<div className="flex flex-col">
			<p
				className="px-2 pt-1 pb-1.5 font-medium text-muted-foreground text-xs"
				id={id}
			>
				{label}
			</p>
			<div
				aria-labelledby={id}
				className="flex flex-col"
				onKeyDown={step}
				role="radiogroup"
			>
				{options.map((option) => {
					const checked = option.value === value;
					return (
						// biome-ignore lint/a11y/useSemanticElements: a whole row with a check mark at its end (the Threads look); the radio role, arrow keys and one tab stop are kept
						<button
							aria-checked={checked}
							className="flex min-h-10 w-full items-center justify-between gap-3 rounded-md px-2 text-left text-sm outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
							data-value={option.value}
							key={option.value}
							onClick={() => onChange(option.value)}
							role="radio"
							tabIndex={checked ? 0 : -1}
							type="button"
						>
							<span className="min-w-0 truncate">{option.label}</span>
							<CheckIcon
								aria-hidden="true"
								className={cn(
									"size-4 shrink-0",
									checked ? "opacity-100" : "opacity-0"
								)}
							/>
						</button>
					);
				})}
			</div>
		</div>
	);
}

function SwitchRow({
	checked,
	hint,
	label,
	onChange,
}: {
	checked: boolean;
	hint: string;
	label: string;
	onChange: (next: boolean) => void;
}) {
	const id = useId();
	return (
		<label
			className="flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-md px-2 text-sm hover:bg-muted"
			htmlFor={id}
		>
			<span className="flex min-w-0 flex-col">
				<span>{label}</span>
				<span className="text-muted-foreground text-xs">{hint}</span>
			</span>
			<Switch checked={checked} id={id} onCheckedChange={onChange} />
		</label>
	);
}

/**
 * The post options themselves (#788): who can reply and quote, whether
 * replies wait for the author's approval, whether others may react (#6345),
 * and who reads the post where the writer has a choice. The same panel in the composer and on a posted post.
 */
export function PostOptionsPanel<T extends string>({
	audience,
	disabled,
	onChange,
	value,
}: {
	audience?: AudienceChoice<T> | null;
	disabled?: boolean;
	onChange: (next: ReplySettings) => void;
	value: ReplySettings;
}) {
	// Only the author sees the panel, so the viewer's guild is the author's.
	const guild = useViewerGuild();
	return (
		<fieldset
			className="flex min-w-0 flex-col gap-1 disabled:opacity-60"
			disabled={disabled}
		>
			<CheckList
				label="Who can reply and quote"
				onChange={(replyAudience) => onChange({ ...value, replyAudience })}
				options={replyChoices(guild?.name ?? null, value.replyAudience)}
				value={value.replyAudience}
			/>
			<div className="mx-2 my-1 h-px bg-border" />
			<SwitchRow
				checked={value.approveReplies}
				hint="Replies show once you approve them"
				label="Review and approve replies"
				onChange={(approveReplies) => onChange({ ...value, approveReplies })}
			/>
			<SwitchRow
				checked={value.allowReactions}
				hint="Players hold the heart to add an emoji or emote"
				label="Allow reactions"
				onChange={(allowReactions) => onChange({ ...value, allowReactions })}
			/>
			{audience ? (
				<>
					<div className="mx-2 my-1 h-px bg-border" />
					<CheckList
						label="Audience"
						onChange={audience.onChange}
						options={audience.options}
						value={audience.value}
					/>
				</>
			) : null}
		</fieldset>
	);
}

/**
 * The composer's "Post options" button: a popover on a computer, a bottom
 * drawer on a phone. `onOpenChange` keeps the composer's tools row open
 * while the panel has the focus.
 */
export function PostOptionsButton<T extends string>({
	audience,
	inText = false,
	onChange,
	onOpenChange,
	value,
}: {
	audience?: AudienceChoice<T> | null;
	/** It stands under the text (#1552), in line with it, and always in words. */
	inText?: boolean;
	onChange: (next: ReplySettings) => void;
	onOpenChange?: (open: boolean) => void;
	value: ReplySettings;
}) {
	const mobile = useIsMobile();
	const [open, setOpen] = useState(false);
	const toggle = (next: boolean) => {
		setOpen(next);
		onOpenChange?.(next);
	};
	const changed =
		value.replyAudience !== "anyone" ||
		value.approveReplies ||
		value.allowReactions;
	const trigger = (
		<Button
			aria-label={`Post options: ${SUMMARY[value.replyAudience]}`}
			className={cn(
				"rounded-full text-muted-foreground",
				inText && "-ml-2.5",
				changed && "text-foreground"
			)}
			data-testid="post-options"
			onClick={mobile ? () => toggle(true) : undefined}
			size="sm"
			type="button"
			variant="ghost"
		>
			<SlidersHorizontalIcon />
			<span className={inText ? undefined : "max-sm:sr-only"}>
				{SUMMARY[value.replyAudience]}
			</span>
		</Button>
	);
	const panel = (
		<PostOptionsPanel audience={audience} onChange={onChange} value={value} />
	);
	if (mobile) {
		return (
			<>
				{trigger}
				<BottomSheet onOpenChange={toggle} open={open} title="Post options">
					<SheetBody className="px-2 pb-4">{panel}</SheetBody>
				</BottomSheet>
			</>
		);
	}
	return (
		<Popover onOpenChange={toggle} open={open}>
			<PopoverTrigger render={trigger} />
			<PopoverContent
				align={inText ? "start" : "end"}
				aria-label="Post options"
				className="w-80 gap-0 p-1.5"
				data-testid="post-options-panel"
			>
				{panel}
			</PopoverContent>
		</Popover>
	);
}

/**
 * "Post options" from a posted post's menu (#788): the author changes who
 * can reply, approval, reactions and, on a guild page post, who reads it. Each change
 * is saved at once; the server checks it is the author.
 */
export function PostOptionsDialog({
	post,
	open,
	onOpenChange,
	onSaved,
}: {
	post: FeedPost;
	open: boolean;
	onOpenChange: (open: boolean) => void;
	onSaved?: (options: PostOptionsResponse["options"]) => void;
}) {
	const mobile = useIsMobile();
	const queryClient = useQueryClient();
	const allowReactions = post.allowReactions ?? false;
	const approveReplies = post.approveReplies ?? false;
	const replyAudience = post.replyAudience ?? "anyone";
	const only = post.guild?.only ?? null;
	const [value, setValue] = useState<ReplySettings>({
		allowReactions,
		approveReplies,
		replyAudience,
	});
	const [guildOnly, setGuildOnly] = useState(only);
	// Changed in the edit dialog meanwhile (#1574): start from there.
	const sent = `${allowReactions} ${approveReplies} ${replyAudience} ${only}`;
	const [seen, setSeen] = useState(sent);
	if (seen !== sent) {
		setSeen(sent);
		setValue({ allowReactions, approveReplies, replyAudience });
		setGuildOnly(only);
	}
	const save = useMutation({
		mutationFn: (body: Partial<ReplySettings> & { guildOnly?: boolean }) =>
			api.patch<PostOptionsResponse>(
				`/api/social/posts/${post.id}/options`,
				body
			),
		onError: (error, _body, previous) => {
			if (previous) {
				setValue(previous.value);
				setGuildOnly(previous.guildOnly);
			}
			errorToast(error, "Couldn't save the post options.");
		},
		onMutate: () => ({ guildOnly, value }),
		onSuccess: ({ options }) => {
			setValue({
				allowReactions: options.allowReactions,
				approveReplies: options.approveReplies,
				replyAudience: options.replyAudience,
			});
			setGuildOnly(options.guildOnly);
			onSaved?.(options);
			toast.success("Post options saved");
			readOptionsAgain(queryClient, post.id);
		},
	});
	const audience: AudienceChoice<"guild" | "everyone"> | null =
		guildOnly === null
			? null
			: {
					onChange: (next) => {
						setGuildOnly(next === "guild");
						save.mutate({ guildOnly: next === "guild" });
					},
					options: [
						{ label: "Guild members", value: "guild" },
						{ label: "Everyone", value: "everyone" },
					],
					value: guildOnly ? "guild" : "everyone",
				};
	const panel = (
		<PostOptionsPanel
			audience={audience}
			disabled={save.isPending}
			onChange={(next) => {
				setValue(next);
				save.mutate({
					allowReactions: next.allowReactions,
					approveReplies: next.approveReplies,
					replyAudience: next.replyAudience,
				});
			}}
			value={value}
		/>
	);
	if (mobile) {
		return (
			<BottomSheet onOpenChange={onOpenChange} open={open} title="Post options">
				<SheetBody className="px-2 pb-4">{panel}</SheetBody>
			</BottomSheet>
		);
	}
	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent className="max-w-sm gap-2 p-3">
				<DialogHeader className="px-2 pt-1">
					<DialogTitle>Post options</DialogTitle>
				</DialogHeader>
				{panel}
			</DialogContent>
		</Dialog>
	);
}
