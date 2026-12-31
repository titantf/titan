"use client";

import {
	type InfiniteData,
	useMutation,
	useQueryClient,
} from "@tanstack/react-query";
import {
	BellIcon,
	BellOffIcon,
	CodeIcon,
	EyeOffIcon,
	FlagIcon,
	LinkIcon,
	PencilIcon,
	PinIcon,
	PinOffIcon,
	SlidersHorizontalIcon,
	Trash2Icon,
} from "lucide-react";
import dynamic from "next/dynamic";
import { useState } from "react";
import { ActionMenu, type MenuAction } from "@/components/core/action-menu";
import { ActionsButton } from "@/components/core/actions-button";
import { ConfirmDialog } from "@/components/core/confirm-button";
import { ReportContentDialog } from "@/components/support/report-content-dialog";
import { useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import { deleteOrGone } from "@/lib/delete-gone";
import { useInstantSave } from "@/lib/instant-save";
import { platform } from "@/lib/platform";
import { toast } from "@/lib/toast";
import { dropPost } from "./feed-posts";
import { errorToast } from "./feedback";
import { useHideKind } from "./hide-kind";
import { useHighlightMenu } from "./highlight";
import { canPinToHome, useHomePin } from "./home-pin";
import { useNewsMenuActions } from "./news/news-menu-items";
import { NewsSettingsDialog } from "./news/news-settings-dialog";
import {
	useApplyEdit,
	useRefreshPostPage,
	withPostOptions,
	withSubscription,
} from "./post-edits";
import { postHref } from "./post-href";
import { PostOptionsDialog } from "./post-options";
import type { FeedPage, FeedPost } from "./types";
import { useAwardMenu } from "./use-award";
import { countShare } from "./view-source";

/* The composer comes with it, so it loads on the first "Edit". */
const EditPostDialog = dynamic(
	() => import("./edit-post-dialog").then((m) => m.EditPostDialog),
	{ ssr: false }
);

interface MenuState {
	/** Staff removing someone else's post. */
	asStaff: boolean;
	/** "Give an award" on someone else's post (#172). */
	award: MenuAction[];
	copyLink: () => void;
	/** The paid highlight (#345): buy one, or as staff remove it. */
	highlight: MenuAction[];
	onDelete: () => void;
	onEdit: () => void;
	/** Hides posts of this kind; not offered outside the home feed (#1707). */
	onFewer?: () => void;
	onOptions: () => void;
	onPin: () => void;
	onReport: () => void;
	onSubscribe: () => void;
	pinning: boolean;
	signedIn: boolean;
	subscribed: boolean;
}

/** What the question before a delete says: whose post goes, and from where. */
function deleteWords(post: FeedPost, viewerId: string | undefined) {
	const other = Boolean(post.author) && viewerId !== post.author?.id;
	const name = post.author?.name ?? "this player";
	if (other && post.guestbook && !post.canModerate) {
		return {
			description: `${name}'s post will be removed from your guestbook for everyone.`,
			title: "Delete this post?",
		};
	}
	if (other && post.canModerate) {
		return {
			description: `Hides ${name}'s post from the feed. Everyone sees "deleted by an administrator" in its place. To give a reason or warn the author, use Moderation in the admin panel.`,
			title: "Remove this post?",
		};
	}
	return {
		description: post.guestbook
			? "Your post will be permanently wiped from the guestbook."
			: "Your post will be permanently wiped from the feed.",
		title: "Delete post?",
	};
}

const when = (ok: boolean, ...actions: MenuAction[]) => (ok ? actions : []);

/** The menu's rows, in order; `news` are a news post's own. */
function postActions(
	post: FeedPost,
	news: MenuAction[],
	m: MenuState
): MenuAction[] {
	const pinnable = canPinToHome(post);
	return [
		{
			icon: <LinkIcon />,
			id: "copy",
			label: "Copy link",
			onSelect: m.copyLink,
		},
		...when(m.signedIn, {
			icon: m.subscribed ? <BellOffIcon /> : <BellIcon />,
			id: "subscribe",
			label: m.subscribed ? "Unsubscribe" : "Subscribe",
			onSelect: m.onSubscribe,
		}),
		...m.award,
		...news,
		...when(Boolean(m.onFewer), {
			icon: <EyeOffIcon />,
			id: "fewer",
			label: "Show fewer like this",
			onSelect: m.onFewer,
		}),
		...when(
			post.canEdit,
			{
				icon: <PencilIcon />,
				id: "edit",
				label: "Edit",
				onSelect: m.onEdit,
			},
			{
				icon: <SlidersHorizontalIcon />,
				id: "options",
				label: "Post options",
				onSelect: m.onOptions,
			}
		),
		// The words as they were typed: a player's post, for everyone (#1415).
		...when(post.kind === "user" && post.deleted === 0, {
			href: `/activity/${post.id}?source=1`,
			icon: <CodeIcon />,
			id: "source",
			label: "View source",
		}),
		...when(post.canReport, {
			icon: <FlagIcon />,
			id: "report",
			label: "Report",
			onSelect: m.onReport,
		}),
		// Staff only (#811); the server answers 403 to everyone else.
		...when(pinnable, {
			disabled: m.pinning,
			icon: post.homePinned ? <PinOffIcon /> : <PinIcon />,
			id: "home-pin",
			label: post.homePinned ? "Unpin from home" : "Pin to home",
			onSelect: m.onPin,
			section: true,
		}),
		...m.highlight,
		...when(post.canDelete, {
			destructive: true,
			icon: <Trash2Icon />,
			id: "delete",
			label: m.asStaff ? "Remove" : "Delete",
			onSelect: m.onDelete,
			section: !pinnable,
		}),
	];
}

/**
 * A feed post's actions menu (a bottom sheet on phones) and the dialogs it
 * opens. A chunk of its own: post-card.tsx draws a stand-in button and mounts
 * this, open, on the first press (see core/lazy-menu.tsx).
 */
export function PostMenu({
	post,
	onDeleted,
	onEdited,
	onPinned,
	onReported,
}: {
	post: FeedPost;
	onDeleted?: (id: string) => void;
	/** The post in its new version: edited, highlighted, awarded and so on. */
	onEdited?: (post: FeedPost) => void;
	onPinned?: (pinned: boolean) => void;
	onReported?: () => void;
}) {
	const [confirm, setConfirm] = useState(false);
	const [reporting, setReporting] = useState(false);
	const [newsSettings, setNewsSettings] = useState(false);
	// Mounted from the first open on, so it keeps what was saved since.
	const [options, setOptions] = useState<boolean | null>(null);
	const [editing, setEditing] = useState<boolean | null>(null);
	const applyEdit = useApplyEdit();
	const refreshPage = useRefreshPostPage();
	const queryClient = useQueryClient();
	const [saved, setSaved] = useState({
		on: post.subscribed,
		sent: post.subscribed,
	});
	// Changed in a window over the feed, or read again.
	if (saved.sent !== post.subscribed) {
		setSaved({ on: post.subscribed, sent: post.subscribed });
	}
	const me = useMe();
	/** Staff removing someone else's post: say so, not "your post". */
	const asStaff =
		post.canModerate &&
		Boolean(post.author) &&
		me.data?.user.id !== post.author?.id;
	const words = deleteWords(post, me.data?.user.id);
	const remove = useMutation({
		mutationFn: () => deleteOrGone(`/api/social/posts/${post.id}`),
		onError: (error) => errorToast(error),
		// The dialog is gone by now: say that it runs (#1533).
		onMutate: () => {
			toast.loading(asStaff ? "Removing the post" : "Deleting the post", {
				id: `delete-post-${post.id}`,
			});
		},
		onSettled: () => {
			toast.dismiss(`delete-post-${post.id}`);
		},
		onSuccess: () => {
			toast.success(asStaff ? "Post removed" : "Post deleted");
			dropPost(queryClient, post.id);
			onDeleted?.(post.id);
		},
	});
	const subscribe = useInstantSave<boolean, { subscribed: boolean }>({
		failed: (next) =>
			next ? "You are not subscribed" : "You are still subscribed",
		onSaved: (data) => {
			setSaved({ on: data.subscribed, sent: post.subscribed });
			// The feeds keep the post for Back.
			queryClient.setQueriesData<InfiniteData<FeedPage>>(
				{ queryKey: ["social", "feed"] },
				(feed) => withSubscription(feed, post.id, data.subscribed)
			);
			toast.success(
				data.subscribed
					? "You will be notified about new comments."
					: "Notifications turned off for this post."
			);
		},
		refresh: refreshPage,
		save: (next) =>
			api.put(`/api/social/posts/${post.id}/subscription`, {
				subscribed: next,
			}),
		scope: ["post-subscription", post.id],
		// The menu shows the tap itself.
		views: [],
	});
	const subscribed = subscribe.isPending ? subscribe.variables : saved.on;
	const signedIn = post.canReport || post.canDelete || post.canEdit;
	const copyLink = async () => {
		try {
			await navigator.clipboard.writeText(
				`${platform().origin()}${postHref(post.id)}`
			);
			toast.success("Link copied");
			countShare(post.id);
		} catch {
			toast.error("Could not copy the link");
		}
	};
	const pin = useHomePin(post, onPinned);
	const highlight = useHighlightMenu(post, onEdited);
	const award = useAwardMenu({
		address: `/api/social/posts/${post.id}`,
		canAward: Boolean(post.canAward),
		onAwarded: (awards) => {
			const next = { ...post, awards };
			onEdited?.(next);
			applyEdit(next);
		},
		what: "post",
	});
	const hideKind = useHideKind();
	const news = useNewsMenuActions(
		post.news && signedIn ? post.news.bot : null,
		() => setNewsSettings(true)
	);
	const actions = postActions(post, news, {
		asStaff,
		award: award.actions,
		copyLink,
		highlight: highlight.actions,
		onDelete: () => setConfirm(true),
		onEdit: () => setEditing(true),
		onFewer: hideKind?.(post.kind),
		onOptions: () => setOptions(true),
		onPin: () => pin.mutate(!post.homePinned),
		onReport: () => setReporting(true),
		onSubscribe: () => subscribe.mutate(!subscribed),
		pinning: pin.isPending,
		signedIn,
		subscribed,
	});
	return (
		<>
			<ActionMenu
				actions={actions}
				title="Post actions"
				trigger={<ActionsButton label="Post actions" />}
			/>
			<ConfirmDialog
				confirmLabel={asStaff ? "Remove" : "Delete"}
				description={words.description}
				destructive
				hold
				onConfirm={() => remove.mutate()}
				onOpenChange={setConfirm}
				open={confirm}
				title={words.title}
			/>
			{award.dialogs}
			{highlight.dialogs}
			{options === null ? null : (
				<PostOptionsDialog
					onOpenChange={setOptions}
					onSaved={(changed) => {
						const next = withPostOptions(post, changed);
						onEdited?.(next);
						applyEdit(next);
					}}
					open={options}
					post={post}
				/>
			)}
			{editing === null ? null : (
				<EditPostDialog
					onEdited={onEdited}
					onOpenChange={setEditing}
					open={editing}
					post={post}
				/>
			)}
			{post.news ? (
				<NewsSettingsDialog
					onOpenChange={setNewsSettings}
					open={newsSettings}
				/>
			) : null}
			<ReportContentDialog
				onOpenChange={setReporting}
				onReported={onReported}
				open={reporting}
				targetId={post.id}
				type={post.guestbook ? "profile_comment" : "post"}
			/>
		</>
	);
}
