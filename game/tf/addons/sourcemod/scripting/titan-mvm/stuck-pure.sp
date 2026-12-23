// titan-mvm: the pure part of the stuck robot watch (#1543), no game state: how long a robot may
// stand still, and what happens to it then. Included before stuck.sp by titan-mvm.sp and by
// tests/test-titan-mvm-stuck.sp on its own; scripts/game/mvm-stuck.test.ts runs these rules too.
// Needs <sourcemod>.

#define STUCK_AFTER 10         // seconds a robot may try to walk without getting anywhere
#define STUCK_WORKER_AFTER 20  // Snipers, Engineers, Spies and Medics stop and turn more
#define STUCK_PATIENT_AFTER 30 // a door or a defender is in the way: both may go on their own
#define STUCK_REPORTS 3        // seconds in a row its own bot says it is stuck
#define STUCK_MOVES 2          // moves before it is removed

#define STUCK_LEAVE 0
#define STUCK_MOVE 1
#define STUCK_REMOVE 2

/** Seconds without progress before a robot counts as stuck. */
stock int Stuck_Wait(bool worker, bool patient)
{
	if (patient)
	{
		return STUCK_PATIENT_AFTER;
	}
	return worker ? STUCK_WORKER_AFTER : STUCK_AFTER;
}

/**
 * What to do with a robot that made no progress for `still` seconds. `reports`: seconds in a row
 * its own bot said it is stuck. A bot only says so while it tries to walk, so a robot that stands
 * on purpose (a sniper spot, a building, a patient, its squad, the hatch) has 0 and is left alone.
 */
stock int Stuck_Decide(int still, int reports, int moves, bool worker, bool patient)
{
	if (reports < STUCK_REPORTS || still < Stuck_Wait(worker, patient))
	{
		return STUCK_LEAVE;
	}
	return moves < STUCK_MOVES ? STUCK_MOVE : STUCK_REMOVE;
}
