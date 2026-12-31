"use client";

import {
	SPONSORED_POWER_ACTIONS,
	type SponsoredMachine,
	type SponsoredServerPanel,
} from "@hype/contracts/sponsored-server-panel";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";

import { Panel, PanelTitle } from "@/components/admin/kit/surface";

import { HostStatusPanel } from "../admin/hosts/host-status";
import { StaleNote } from "../admin/hosts/stale-note";
import { LoadError, SkeletonRows } from "../admin/staff-list-parts";
import {
	sponsoredApi,
	sponsoredMachineQuery,
	sponsoredPanelQuery,
} from "./panel-queries";

/** Why there is nothing to show or press, and what to do instead. */
function MachineNote({
	connection,
}: {
	connection: Exclude<SponsoredMachine["connection"], "ready">;
}) {
	return (
		<Panel aria-label="Status">
			<PanelTitle title="Status" />
			<p className="mt-2 text-muted-foreground text-sm">
				{connection === "none" ? (
					<>
						This server cannot be started or stopped from the site yet. To
						restart it,{" "}
						<Link className="underline" href="/tickets/new">
							open a ticket
						</Link>{" "}
						and staff do it.
					</>
				) : (
					"The server's machine does not answer right now. This page keeps trying."
				)}
			</p>
		</Panel>
	);
}

/** Whether the server runs, how busy it is, and start, restart and stop. */
export function SponsoredMachinePanel({
	server,
}: {
	server: SponsoredServerPanel;
}) {
	const queryClient = useQueryClient();
	const machine = useQuery(sponsoredMachineQuery(server.id));
	if (!machine.data) {
		return machine.isError ? (
			<LoadError
				error={machine.error}
				onRetry={() => machine.refetch()}
				title="The status did not load"
			/>
		) : (
			<SkeletonRows className="h-40 rounded-xl" count={1} />
		);
	}
	const { canPower, connection, playersOnline, state, stats } = machine.data;
	if (connection !== "ready") {
		return <MachineNote connection={connection} />;
	}
	return (
		<>
			<StaleNote read={machine} />
			<HostStatusPanel
				actions={SPONSORED_POWER_ACTIONS}
				canPower={canPower}
				hint={
					canPower
						? ""
						: "Starting and stopping is not switched on for this server yet. Open a ticket and staff do it."
				}
				power={{
					api: sponsoredApi(server.id, "/power"),
					note: "The owner, the co-admins and Titan staff can read it.",
					onSent: () => {
						for (const { queryKey } of [
							sponsoredMachineQuery(server.id),
							sponsoredPanelQuery(server.id),
						]) {
							queryClient.invalidateQueries({ queryKey });
						}
					},
				}}
				status={{
					host: {
						address: server.address,
						countryId: server.countryId,
						flagId: server.flagId,
						id: server.id,
						kind: null,
						name: server.name,
						problem: null,
						region: server.region,
						writes: canPower,
					},
					playersOnline,
					state,
					stats,
				}}
			/>
		</>
	);
}
