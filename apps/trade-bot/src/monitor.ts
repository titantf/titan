// biome-ignore-all lint/style/noExcessiveClassesPerFile: the monitor and the error it throws when another process holds the lease
// Liveness + safety loop, every HEARTBEAT_INTERVAL:
//  - inventory watchdog: count the bot's keys; above the soft cap → alert
//    (sweep to cold storage), above the hard cap → pause intake (health 503,
//    the backend stops taking new orders) until swept;
//  - heartbeat to the backend: renews the single-instance lease and tells
//    the server whether the Keys flow may take new orders.
import { randomBytes } from "node:crypto";

import type { Logger } from "pino";
import type { LeaseBackend } from "./backend";
import { BackendError } from "./backend";
import type { HealthStatus } from "./health";

export class LeaseHeldError extends Error {
	constructor(
		message = "another trade bot instance holds the backend lease",
		options: { cause?: unknown } = {}
	) {
		super(message, options);
		this.name = "LeaseHeldError";
	}
}

export interface MonitorOptions {
	alert: (event: string, fields: Record<string, unknown>) => unknown;
	backend: LeaseBackend;
	/** Keys in the bot's TF2 inventory (throws when Steam is unavailable). */
	countKeys: () => Promise<number>;
	hardCap: number;
	healthy: () => boolean;
	instanceId?: string;
	logger: Logger;
	/** The lease was taken by another instance while running: stop. */
	onLeaseLost: () => void;
	softCap: number;
	status: HealthStatus;
}

const isLeaseHeld = (error: unknown): boolean =>
	error instanceof BackendError && error.code === "LEASE_HELD";

export class BotMonitor {
	readonly instanceId: string;
	private readonly options: MonitorOptions;
	private inventoryKeys: number | null = null;

	constructor(options: MonitorOptions) {
		this.options = options;
		this.instanceId = options.instanceId ?? randomBytes(16).toString("hex");
	}

	private payload() {
		return {
			healthy: this.options.healthy(),
			instanceId: this.instanceId,
			inventoryKeys: this.inventoryKeys,
			paused: this.options.status.inventoryPaused,
		};
	}

	/** Take the lease before logging into Steam. Throws LeaseHeldError when another bot runs. */
	async acquire(): Promise<void> {
		try {
			await this.options.backend.heartbeat({
				...this.payload(),
				healthy: false,
			});
		} catch (error) {
			if (isLeaseHeld(error)) {
				throw new LeaseHeldError(undefined, { cause: error });
			}
			throw error;
		}
	}

	/** Inventory check + heartbeat. Never throws. */
	async tick(): Promise<void> {
		const { logger, status, softCap, hardCap } = this.options;
		try {
			this.inventoryKeys = await this.options.countKeys();
			const paused = this.inventoryKeys >= hardCap;
			if (paused) {
				this.options.alert("inventory.hard_cap", {
					hardCap,
					keys: this.inventoryKeys,
				});
			} else if (this.inventoryKeys >= softCap) {
				this.options.alert("inventory.soft_cap", {
					keys: this.inventoryKeys,
					softCap,
				});
			}
			if (paused !== status.inventoryPaused) {
				logger.warn(
					{ keys: this.inventoryKeys, paused },
					paused ? "intake paused: sweep keys" : "intake resumed"
				);
			}
			status.inventoryPaused = paused;
		} catch (error) {
			logger.warn({ err: error }, "inventory check failed");
		}
		try {
			await this.options.backend.heartbeat(this.payload());
		} catch (error) {
			if (isLeaseHeld(error)) {
				this.options.alert("bot.lease_lost", { instanceId: this.instanceId });
				this.options.onLeaseLost();
				return;
			}
			logger.warn({ err: error }, "heartbeat failed");
		}
	}

	async release(): Promise<void> {
		await this.options.backend.releaseLease(this.instanceId);
	}
}
