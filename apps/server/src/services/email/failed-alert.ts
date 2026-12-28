// Staff hear of an email that will never arrive. Most emails are sent by the
// process that queued them and not by the `email-send` job, so both raise the
// same alert: one window on the job's run, shared by every process.
import { sendJobAlert } from "../../jobs/alert";

/** The job whose run holds the alert window. */
export const EMAIL_SEND_JOB = "email-send";
export const EMAIL_FAILED_ALERT = "email-failed";

export const failedEmailsText = (failed: number): string =>
	`Some emails to players could not be sent and are not tried again. Failed in this run: ${failed}. The reason is in the site's log (email.send_failed).`;

/** Tell staff, unless they were told a short while ago. Never throws. */
export async function alertFailedEmails(
	failed: number,
	send: typeof sendJobAlert = sendJobAlert
): Promise<void> {
	if (failed === 0) {
		return;
	}
	const message = failedEmailsText(failed);
	await send({
		job: EMAIL_SEND_JOB,
		kind: EMAIL_FAILED_ALERT,
		lines: [message],
		staff: message,
		title: `Job alert: ${EMAIL_SEND_JOB}`,
	});
}
