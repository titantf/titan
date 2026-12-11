"use client";

import type {
	StaffEmail,
	StaffEmailOverview,
	StaffEmailStatus,
} from "@hype/contracts/staff-email";
import { Alert, AlertDescription, AlertTitle } from "@hype/ui/components/alert";
import { Button } from "@hype/ui/components/button";
import { useQuery } from "@tanstack/react-query";
import { CloudOffIcon, MailIcon, PlugZapIcon } from "lucide-react";
import { useState } from "react";

import { Panel, PanelTitle, StaffPage } from "@/components/admin/kit/surface";
import { LoadError } from "@/components/admin/people/list-states";
import { SkeletonOf } from "@/components/site/skullet";
import { api } from "@/lib/api-client";

import { AddressForm } from "./address-form";
import { AddressStatus } from "./address-status";
import { EMAIL_KEY } from "./email-state";
import { MembersPanel } from "./members-panel";
import { OutsideRules } from "./outside-rules";

/** Lays out the skeleton only (never shown): one address waiting for its link. */
const SAMPLE: StaffEmailOverview = {
	canManageAll: false,
	members: [],
	mine: {
		address: "sample@titan.tf",
		canRemove: true,
		claimed: true,
		destination: "sample@example.com",
		forwarding: null,
		handle: "sample",
		match: "hype",
		origin: "hype",
		ruleId: null,
		state: "waiting",
		updatedAt: null,
		userId: "sample",
		verificationSent: true,
		verifiedAt: null,
	},
	outside: [],
	status: { configured: true, domain: "titan.tf", error: null, reason: null },
};

/** Not connected to Cloudflare, or Cloudflare refused: no form, the reason instead. */
function StatusAlert({
	canManageAll,
	onRetry,
	status,
}: {
	canManageAll: boolean;
	onRetry: () => void;
	status: StaffEmailStatus;
}) {
	if (!status.configured) {
		return (
			<Alert variant="destructive">
				<PlugZapIcon aria-hidden />
				<AlertTitle>Staff email is not connected to Cloudflare</AlertTitle>
				<AlertDescription>
					<p>{status.reason}</p>
					{canManageAll ? (
						<p>
							Give the website's server CLOUDFLARE_EMAIL_ROUTING_TOKEN (or
							CLOUDFLARE_EMAIL_ROUTING_TOKEN_FILE), CLOUDFLARE_ACCOUNT_ID and
							CLOUDFLARE_ZONE_ID. The token needs Email Routing Addresses: Edit
							on the account and Email Routing Rules: Edit on the{" "}
							{status.domain} zone.
						</p>
					) : null}
				</AlertDescription>
			</Alert>
		);
	}
	return (
		<Alert role="alert" variant="destructive">
			<CloudOffIcon aria-hidden />
			<AlertTitle>Cloudflare did not answer as expected</AlertTitle>
			<AlertDescription>
				<p>{status.error}</p>
				<p>
					Nothing was changed. Addresses show again once Cloudflare answers.
				</p>
				<Button className="mt-2" onClick={onRetry} size="sm" variant="outline">
					Try again
				</Button>
			</AlertDescription>
		</Alert>
	);
}

/** The viewer's own address: set it up, or where it stands and what is next. */
function MyAddress({
	domain,
	mine,
}: {
	domain: string;
	mine: StaffEmail | null;
}) {
	const [editing, setEditing] = useState(false);
	const showForm = !mine || (mine.claimed && editing);
	return (
		<Panel className="space-y-4">
			<PanelTitle
				actions={
					mine?.claimed && !editing ? (
						<Button
							onClick={() => setEditing(true)}
							size="sm"
							variant="outline"
						>
							Change
						</Button>
					) : null
				}
				hint={`Mail to your @${domain} address lands in your own inbox. It only receives: you reply from that inbox.`}
				icon={MailIcon}
				title="Your address"
			/>
			{mine ? <AddressStatus email={mine} userId={null} who={null} /> : null}
			{showForm ? (
				<AddressForm
					domain={domain}
					initial={
						mine ? { destination: mine.destination, handle: mine.handle } : null
					}
					onCancel={mine ? () => setEditing(false) : undefined}
					onSaved={() => setEditing(false)}
					owner={null}
					userId={null}
				/>
			) : null}
		</Panel>
	);
}

function Board({
	data,
	onRetry,
	viewerId,
}: {
	data: StaffEmailOverview;
	onRetry: () => void;
	viewerId: string;
}) {
	const { status } = data;
	if (!status.configured || status.error) {
		return (
			<StatusAlert
				canManageAll={data.canManageAll}
				onRetry={onRetry}
				status={status}
			/>
		);
	}
	return (
		<div className="space-y-5">
			<MyAddress domain={status.domain} mine={data.mine} />
			{data.canManageAll ? (
				<>
					<MembersPanel
						domain={status.domain}
						members={data.members}
						viewerId={viewerId}
					/>
					<OutsideRules
						domain={status.domain}
						members={data.members}
						rules={data.outside}
					/>
				</>
			) : null}
		</div>
	);
}

/** Admin → People → Staff email: own address for admins, everyone's for owners. */
export function StaffEmailManager({ viewerId }: { viewerId: string }) {
	const { data, error, refetch } = useQuery({
		queryFn: () => api.get<StaffEmailOverview>("/api/admin/email"),
		queryKey: EMAIL_KEY,
	});
	return (
		<StaffPage
			description="Every admin and owner can have a staff address that Cloudflare forwards to their own inbox."
			title="Staff email"
		>
			{error && !data ? (
				<LoadError
					error={error}
					onRetry={() => refetch()}
					title="Staff email did not load"
				/>
			) : (
				<SkeletonOf data={data} label="Loading staff email" sample={SAMPLE}>
					{(overview) => (
						<Board
							data={overview}
							onRetry={() => refetch()}
							viewerId={viewerId}
						/>
					)}
				</SkeletonOf>
			)}
		</StaffPage>
	);
}
