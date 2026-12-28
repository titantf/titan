"use client";

import {
	isTestSetupBusy,
	TEST_SETUP_LABELS,
	type TestServer,
} from "@hype/contracts/staff-test-servers";
import { useQuery } from "@tanstack/react-query";
import { FlaskConicalIcon } from "lucide-react";
import Link from "next/link";

import { StatusPill, type Tone } from "@/components/admin/kit/status-pill";
import { Panel, PanelTitle } from "@/components/admin/kit/surface";

import { LoadError, SkeletonRows } from "../staff-list-parts";
import { hostHref } from "./host-links";
import { TestServerActions } from "./test-server-actions";
import { TestServerCreate } from "./test-server-create";
import { testServersQuery } from "./test-server-queries";

/** One word for how a test server is doing, with its colour. */
export function testServerState({ setup, status }: TestServer): {
	label: string;
	tone: Tone;
} {
	if (status === "hibernated") {
		return { label: "Asleep", tone: "neutral" };
	}
	if (status === "deleting") {
		return { label: "Deleting", tone: "wait" };
	}
	if (status !== "active") {
		return { label: "Getting ready", tone: "wait" };
	}
	if (!setup) {
		return { label: "Not set up", tone: "neutral" };
	}
	const label = TEST_SETUP_LABELS[setup.state];
	if (isTestSetupBusy(setup.state)) {
		return { label, tone: "wait" };
	}
	return { label, tone: setup.state === "failed" ? "bad" : "good" };
}

function TestServerRow({ server }: { server: TestServer }) {
	const { id, name, region, setup } = server;
	const state = testServerState(server);
	const where = [region, setup?.version ? `Titan ${setup.version}` : null]
		.filter(Boolean)
		.join(" · ");
	return (
		<li className="space-y-2 border-border/60 border-b py-3 last:border-b-0">
			<div className="flex flex-wrap items-center gap-x-3 gap-y-1">
				<div className="min-w-0 flex-1 basis-48">
					{/* Its pages need the row that a setup makes. */}
					{setup ? (
						<Link
							className="break-all font-medium text-sm hover:underline"
							href={hostHref(id)}
						>
							{name}
						</Link>
					) : (
						<p className="break-all font-medium text-sm">{name}</p>
					)}
					<p className="text-muted-foreground text-xs">{where}</p>
				</div>
				<StatusPill dot tone={state.tone}>
					{state.label}
				</StatusPill>
			</div>
			{setup?.message ? (
				<p className="break-words text-muted-foreground text-sm">
					{setup.message}
				</p>
			) : null}
			<TestServerActions server={server} />
		</li>
	);
}

/** Servers staff make themselves to try a plugin before players get it. */
export function TestServersPanel() {
	const servers = useQuery(testServersQuery);
	const { data } = servers;
	if (!data) {
		return servers.error ? (
			<LoadError
				error={servers.error}
				onRetry={() => servers.refetch()}
				title="Could not load the test servers"
			/>
		) : (
			<SkeletonRows className="h-24 rounded-xl" count={1} />
		);
	}
	return (
		<Panel aria-label="Test servers" className="space-y-3">
			<PanelTitle
				hint={
					data.problem ??
					"Try a plugin here before players get it. Players cannot join, and nothing on it reaches real accounts."
				}
				icon={FlaskConicalIcon}
				title="Test servers"
			/>
			{data.problem ? null : <TestServerCreate />}
			{data.items.length > 0 ? (
				<ul>
					{data.items.map((server) => (
						<TestServerRow key={server.id} server={server} />
					))}
				</ul>
			) : null}
		</Panel>
	);
}
