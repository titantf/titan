"use client";

import { useRef, useState } from "react";

import { SAMPLE_CODE, SAMPLE_SETUP } from "./sample-two-step";
import type { VerifyFailure, VerifyRequest } from "./types";

/** Wrong codes the sample allows before it locks (suggested for the server). */
const MAX_TRIES = 5;
const LOCK_MS = 15 * 60_000;
const DELAY_MS = 450;

/**
 * A stand-in for the server in the preview: accepts `SAMPLE_CODE` and the
 * sample backup codes (each once), counts wrong tries, locks for 15 minutes
 * after five, and remembers when a code was last accepted.
 */
export function useSampleServer(now: number) {
	const tries = useRef(MAX_TRIES);
	const lockedUntil = useRef<string | null>(null);
	const used = useRef(new Set<string>());
	const [lastVerifiedAt, setLastVerifiedAt] = useState<number | null>(null);

	const check = (request: VerifyRequest): VerifyFailure | null => {
		if (lockedUntil.current) {
			return {
				code: "ACCOUNT_TEMPORARILY_LOCKED",
				lockedUntil: lockedUntil.current,
			};
		}
		const right =
			request.kind === "totp"
				? request.code === SAMPLE_CODE
				: SAMPLE_SETUP.backupCodes.includes(request.code) &&
					!used.current.has(request.code);
		if (right) {
			if (request.kind === "backup") {
				used.current.add(request.code);
			}
			tries.current = MAX_TRIES;
			setLastVerifiedAt(now);
			return null;
		}
		tries.current -= 1;
		if (tries.current <= 0) {
			lockedUntil.current = new Date(now + LOCK_MS).toISOString();
			return {
				code: "ACCOUNT_TEMPORARILY_LOCKED",
				lockedUntil: lockedUntil.current,
			};
		}
		return {
			code: request.kind === "totp" ? "INVALID_CODE" : "INVALID_BACKUP_CODE",
			triesLeft: tries.current,
		};
	};

	return {
		/** Backup codes used up in this preview. */
		backupCodesUsed: () => used.current.size,
		lastVerifiedAt,
		verify: (request: VerifyRequest) =>
			new Promise<VerifyFailure | null>((resolve) => {
				setTimeout(() => resolve(check(request)), DELAY_MS);
			}),
	};
}
