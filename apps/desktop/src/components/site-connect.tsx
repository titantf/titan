/**
 * "Connect" on a titan.tf page inside the launcher (pages/site.tsx). A link
 * on a page can name any address, so only a server in the live list is joined
 * at once; for another one the player is asked first. A server the party bar
 * or the list on Home leads to (#2202) comes from titan.tf itself: no question.
 * Mounted at the app root, so it also shows what Rust finds out after a click
 * (`launcher://problem`).
 */
import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
} from "@hype/ui/components/alert-dialog";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

import { keys, useCommand, useEvent } from "../lib/queries";
import { isListedAddress } from "../lib/servers";
import { onSiteJoin } from "../lib/site-join";
import { call } from "../lib/tauri";
import { within } from "../lib/time-limit";
import type { Server } from "../lib/types";

/** How long a click waits for the server list. */
const LIST_MS = 5000;

const showProblem = (text: string) => {
	toast.error(text);
};

export function SiteConnect() {
	const client = useQueryClient();
	const { mutate: connect } = useCommand("connect_server");
	const [address, setAddress] = useState("");
	const [open, setOpen] = useState(false);

	const onConnect = useCallback(
		async (asked: string) => {
			const list = client.fetchQuery({
				queryFn: () => call("list_servers"),
				queryKey: keys.servers,
				staleTime: 60_000,
			});
			// Without a fresh list the last one decides; with none at all the
			// player is asked.
			const servers = await within(list, LIST_MS, "The list is late.").catch(
				() => client.getQueryData<Server[]>(keys.servers) ?? []
			);
			if (isListedAddress(servers, asked)) {
				connect({ address: asked });
			} else {
				setAddress(asked);
				setOpen(true);
			}
		},
		[client, connect]
	);
	useEvent("site://connect", onConnect);
	useEffect(() => onSiteJoin((to) => connect({ address: to })), [connect]);
	useEvent("launcher://problem", showProblem);

	return (
		<AlertDialog onOpenChange={setOpen} open={open}>
			<AlertDialogContent>
				<AlertDialogHeader>
					<AlertDialogTitle>Join this server?</AlertDialogTitle>
					<AlertDialogDescription>
						A link on the page wants to connect you to{" "}
						<span className="break-all font-medium text-foreground">
							{address}
						</span>
						, which isn't in the Titan server list. Join only if you trust it.
					</AlertDialogDescription>
				</AlertDialogHeader>
				<AlertDialogFooter>
					<AlertDialogCancel>Don't join</AlertDialogCancel>
					<AlertDialogAction
						onClick={() => {
							setOpen(false);
							connect({ address });
						}}
					>
						Join
					</AlertDialogAction>
				</AlertDialogFooter>
			</AlertDialogContent>
		</AlertDialog>
	);
}
