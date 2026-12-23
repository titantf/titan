"use client";

import { RecoveryCodesCard } from "./recovery-codes-card";
import { SetupCard } from "./setup-card";
import type { MethodSetup } from "./use-method-setup";

/** There is a card to finish before anything else on the page. */
export const isSettingUp = ({ app, fresh }: MethodSetup): boolean =>
	Boolean(app ?? fresh);

/** The setup in progress: the authenticator app, or the codes to save. */
export function MethodSetupCard({
	accountName,
	doneLabel,
	method,
	onSaved,
}: {
	accountName: string;
	/** The button under the recovery codes. */
	doneLabel?: string;
	method: MethodSetup;
	/** The person saved the recovery codes. */
	onSaved: () => void;
}) {
	if (method.fresh) {
		return (
			<RecoveryCodesCard
				accountName={accountName}
				codes={method.fresh.codes}
				doneLabel={doneLabel}
				onDone={onSaved}
				replaced={method.fresh.replaced}
			/>
		);
	}
	return method.app ? (
		<SetupCard
			accountName={accountName}
			onCancel={method.cancelApp}
			onVerify={method.verifyApp}
			setup={method.app}
		/>
	) : null;
}
