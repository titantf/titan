// Requests the two-step route tests share (#484).
import { expect } from "bun:test";
import type { ConfirmDetails, TwoStepStatus } from "@hype/contracts/two-step";

import {
	mintSessionCookie,
	type SessionUser,
	type TestAuthEnv,
} from "../../testing/session-users";
import type { TestCall } from "../../testing/test-client";

export const API = "/api/core/two-step";

export function twoStepKit(call: TestCall, env: TestAuthEnv) {
	const statusOf = async (user: SessionUser) =>
		(await (await call("GET", API, { user })).json()) as TwoStepStatus;
	const confirm = (
		user: SessionUser,
		kind: "app" | "recovery",
		code: string,
		action: string | null = null
	) => call("POST", `${API}/confirm`, { body: { action, code, kind }, user });
	const adminOpen = async (user: SessionUser) =>
		(await call("GET", "/api/admin/staff", { user })).status === 200;
	const reset = (user: SessionUser, target: { id: string }) =>
		call("POST", `/api/admin/staff/${target.id}/two-step/reset`, {
			body: { reason: "lost phone" },
			user,
		});
	const startSetup = (user: SessionUser) =>
		call("POST", `${API}/app/start`, { user });
	/** Send a request that always asks, confirm exactly that, send it again. */
	const confirmed = async (
		user: SessionUser,
		code: string,
		send: () => Promise<Response>
	): Promise<Response> => {
		const refused = (await (await send()).json()) as {
			error: { code: string; details: ConfirmDetails };
		};
		expect(refused.error.code).toBe("TWO_STEP_REQUIRED");
		expect(refused.error.details.reason).toBe("always");
		await confirm(user, "recovery", code, refused.error.details.action);
		return await send();
	};
	/** A new sign-in of the same person, after they were signed out. */
	const signedInAgain = async (user: SessionUser): Promise<SessionUser> => ({
		...user,
		cookie: await mintSessionCookie(env, user.id),
	});
	return {
		adminOpen,
		confirm,
		confirmed,
		reset,
		signedInAgain,
		startSetup,
		statusOf,
	};
}
