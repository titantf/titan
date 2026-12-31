"use client";

import type {
	StaffReplyRow,
	StaffThreadPatch,
	StaffThreadRow,
} from "@hype/contracts/staff-content";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api-client";
import {
	changeLists,
	changeRows,
	instantView,
	instantViews,
	useInstantSave,
} from "@/lib/instant-save";
import { toast } from "@/lib/toast";

import { fail } from "../content/parts";
import { FORUM_KEY, FORUM_STAFF_API } from "./forum-shared";

type Flag = "archived" | "pinned" | "locked";

/** The menu is gone by now, the dialog may be: say that it runs (#1533). */
const SAVING = "forum-staff-saving";
const running = {
	onMutate: () => {
		toast.loading("Saving", { id: SAVING });
	},
	onSettled: () => {
		toast.dismiss(SAVING);
	},
};

const FLAG_DONE: Record<Flag, { off: string; on: string }> = {
	archived: {
		off: "Unarchived. It is back in the forum feeds.",
		on: "Archived. It is read-only and listed under Archive.",
	},
	locked: {
		off: "Unlocked. Replies are open again.",
		on: "Locked. Nobody can reply.",
	},
	pinned: {
		off: "Unpinned.",
		on: "Pinned. It stays at the top of the forum.",
	},
};

interface FlagChange {
	flag: Flag;
	id: string;
	/** Whether the toast offers to undo it. */
	undo: boolean;
	value: boolean;
}

/** The thread as it looks with the flag set. */
const withFlag = <Row extends StaffThreadRow>(
	row: Row,
	{ flag, value }: FlagChange
): Row => {
	if (flag === "archived") {
		return { ...row, archivedAt: value ? new Date().toISOString() : null };
	}
	return flag === "pinned"
		? { ...row, pinned: value }
		: { ...row, locked: value };
};

/**
 * Staff actions on threads and replies. Pin, lock and archive show on the tap,
 * with an Undo in the toast; remove and restore take the reason the caller asked for.
 * `onChanged` gets the fresh row (to update an open detail panel).
 */
export function useForumActions(onChanged?: (row: StaffThreadRow) => void) {
	const queryClient = useQueryClient();
	const refresh = () => queryClient.invalidateQueries({ queryKey: FORUM_KEY });
	const changed = (row: StaffThreadRow) => {
		onChanged?.(row);
		refresh();
	};

	const patch = useMutation({
		mutationFn: (input: { body: StaffThreadPatch; id: string }) =>
			api.patch<StaffThreadRow>(
				`${FORUM_STAFF_API}/threads/${input.id}`,
				input.body
			),
		onError: fail("Could not update the thread"),
		onMutate: running.onMutate,
		onSettled: running.onSettled,
	});

	const flagSave = useInstantSave<FlagChange, StaffThreadRow>({
		failed: () => "Could not update the thread",
		onSaved: (row, { flag, id, undo, value }) => {
			onChanged?.(row);
			toast.success(
				FLAG_DONE[flag][value ? "on" : "off"],
				undo
					? {
							action: {
								label: "Undo",
								onClick: () => setFlag(id, flag, !value, false),
							},
						}
					: undefined
			);
		},
		refresh,
		save: ({ flag, id, value }) =>
			api.patch<StaffThreadRow>(`${FORUM_STAFF_API}/threads/${id}`, {
				[flag]: value,
			} satisfies StaffThreadPatch),
		scope: [...FORUM_KEY, "flags"],
		views: (client, { id }) => [
			...instantViews<unknown, FlagChange, StaffThreadRow>(
				client,
				[...FORUM_KEY, "threads"],
				{
					saved: (list, _change, answer) =>
						changeRows<StaffThreadRow, unknown>(
							list,
							(row) => row.id === id,
							() => answer
						),
					show: (list, change) =>
						changeRows<StaffThreadRow, unknown>(
							list,
							(row) => row.id === id,
							(row) => withFlag(row, change)
						),
				}
			),
			instantView<StaffThreadRow, FlagChange, StaffThreadRow>({
				queryKey: [...FORUM_KEY, "thread", id],
				saved: (thread, _change, answer) => ({ ...thread, ...answer }),
				show: withFlag,
			}),
		],
	});

	const setFlag = (id: string, flag: Flag, value: boolean, undo = true): void =>
		flagSave.mutate({ flag, id, undo, value });

	const setCategories = (id: string, tagIds: string[], onDone: () => void) =>
		patch.mutate(
			{ body: { tagIds }, id },
			{
				onSuccess: (row) => {
					changed(row);
					toast.success("Categories saved.");
					onDone();
				},
			}
		);

	const moderateThread = useMutation({
		mutationFn: (input: {
			action: "remove" | "restore";
			id: string;
			reason: string;
		}) =>
			api.post<StaffThreadRow>(
				`${FORUM_STAFF_API}/threads/${input.id}/${input.action}`,
				{ reason: input.reason }
			),
		onError: (e, input) => fail(`Could not ${input.action} the thread`)(e),
		onMutate: running.onMutate,
		onSettled: running.onSettled,
		onSuccess: (row, input) => {
			changeLists<StaffThreadRow>(
				queryClient,
				[...FORUM_KEY, "threads"],
				(old) => old.id === row.id,
				() => row
			);
			changed(row);
			toast.success(
				input.action === "remove"
					? "Removed the thread. It is hidden for everyone."
					: "Restored the thread. It is back on the forum."
			);
		},
	});

	const moderateReply = useMutation({
		mutationFn: (input: {
			action: "remove" | "restore";
			id: string;
			reason: string;
		}) =>
			api.post<StaffReplyRow>(
				`${FORUM_STAFF_API}/replies/${input.id}/${input.action}`,
				{ reason: input.reason }
			),
		onError: (e, input) => fail(`Could not ${input.action} the reply`)(e),
		onMutate: running.onMutate,
		onSettled: running.onSettled,
		onSuccess: (row, input) => {
			changeLists<StaffReplyRow>(
				queryClient,
				[...FORUM_KEY, "replies"],
				(old) => old.id === row.id,
				() => row
			);
			refresh();
			toast.success(
				input.action === "remove"
					? "Removed the reply. It is hidden for everyone."
					: "Restored the reply. It is back in its thread."
			);
		},
	});

	return {
		busy:
			patch.isPending || moderateThread.isPending || moderateReply.isPending,
		moderateReply: moderateReply.mutateAsync,
		moderateThread: moderateThread.mutateAsync,
		saving: patch.isPending,
		setCategories,
		setFlag,
		/** A flag is on its way: for a screen that does not show it at once. */
		switching: flagSave.isPending,
	};
}
