"use client";

import {
	PASSKEY_NAME_MAX,
	PASSKEYS_MAX,
	type TwoStepPasskey,
} from "@hype/contracts/two-step";
import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { useState } from "react";

import { ConfirmButton } from "@/components/core/confirm-button";
import { SettingRow, SettingsCard } from "@/components/core/setting-controls";
import { RelativeTime } from "@/components/site/relative-time";
import { formatDate } from "@/lib/format";

import { deviceName, passkeysSupported } from "./passkey-browser";

/** What removing a method means when it is the only one left. */
export const LAST_METHOD_NOTE =
	"This is your only second step. Staff tools stay closed for you without one, until you set one up again.";

function AddPasskey({
	onAdd,
	pending,
}: {
	onAdd: (name: string) => void;
	pending: boolean;
}) {
	const [name, setName] = useState(() => deviceName(navigator.userAgent));
	return (
		<form
			className="flex flex-col gap-2 py-3 sm:flex-row sm:items-end"
			onSubmit={(e) => {
				e.preventDefault();
				onAdd(name.trim() || deviceName(navigator.userAgent));
			}}
		>
			<div className="min-w-0 flex-1 space-y-1.5">
				<label className="block font-medium text-sm" htmlFor="passkey-name">
					Name of the new passkey
				</label>
				<Input
					autoComplete="off"
					disabled={pending}
					id="passkey-name"
					maxLength={PASSKEY_NAME_MAX}
					onChange={(e) => setName(e.target.value)}
					value={name}
				/>
			</div>
			<Button disabled={pending} type="submit" variant="outline">
				{pending ? "Waiting for your device…" : "Add a passkey"}
			</Button>
		</form>
	);
}

/** The account's passkeys, with remove, and one form for another. */
export function PasskeysCard({
	busy,
	last,
	onAdd,
	onRemove,
	adding,
	passkeys,
}: {
	/** "Add" is waiting for the browser. */
	adding: boolean;
	/** Another change is on its way. */
	busy: boolean;
	/** The only method left is the one passkey. */
	last: boolean;
	onAdd: (name: string) => void;
	onRemove: (id: string) => void;
	passkeys: readonly TwoStepPasskey[];
}) {
	const room = passkeys.length < PASSKEYS_MAX;
	return (
		<SettingsCard
			description="Confirm with your fingerprint, face or device PIN, or with a security key. A passkey works only on titan.tf, so a fake site cannot ask for it."
			id="passkeys"
			title="Passkeys"
		>
			{passkeys.map((passkey) => (
				<SettingRow
					description={
						<>
							Added {formatDate(passkey.createdAt)}
							{passkey.lastUsedAt ? (
								<>
									{" · last used "}
									<RelativeTime date={passkey.lastUsedAt} />
								</>
							) : (
								" · not used yet"
							)}
						</>
					}
					key={passkey.id}
					label={<span className="break-words">{passkey.name}</span>}
				>
					<ConfirmButton
						confirmLabel="Remove"
						description={
							last
								? LAST_METHOD_NOTE
								: "You can no longer confirm with it. Delete it in your browser or password manager too."
						}
						destructive
						disabled={busy}
						label={`Remove the passkey ${passkey.name}`}
						onConfirm={() => onRemove(passkey.id)}
						title={`Remove ${passkey.name}?`}
					>
						Remove
					</ConfirmButton>
				</SettingRow>
			))}
			{room && passkeysSupported() ? (
				<AddPasskey onAdd={onAdd} pending={adding} />
			) : null}
			{passkeysSupported() ? null : (
				<p className="py-3 text-muted-foreground text-sm">
					This browser cannot make passkeys. Open this page in another one.
				</p>
			)}
		</SettingsCard>
	);
}
