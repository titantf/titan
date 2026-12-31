// titan-mvm: the pure part of the stuck robot watch (#1543), no game state: how long a robot may
// stand still, and what happens to it then. Included before stuck.sp by titan-mvm.sp and by
// tests/test-titan-mvm-stuck.sp on its own; scripts/game/mvm-stuck.test.ts runs these rules too.
// Needs <sourcemod>.

#define STUCK_AFTER 10         // seconds a robot may try to walk without getting anywhere
#define STUCK_WORKER_AFTER 20  // Snipers, Engineers, Spies and Medics stop and turn more
#define STUCK_PATIENT_AFTER 30 // a door or a defender is in the way: both may go on their own
#define STUCK_REPORTS 3        // seconds in a row its own bot says it is stuck
#define STUCK_KNOWN_AFTER 4    // at a spot where the map held another robot before (#2085)
#define STUCK_MOVES 2          // moves before it is removed
#define STUCK_NEAR 64          // units ahead of a stuck robot: a spot closer is where it stands already
#define STUCK_FURTHER 250      // that much more for each time it walked back (#3209)
#define STUCK_KEEP_HEALTH 100000 // Machine Attacks: hidden helpers that keep a wave open have far more

#define STUCK_SLOWEST 20.0     // units a second: the slowest heavy giants still do twice that

#define STUCK_LEAVE 0
#define STUCK_MOVE 1
#define STUCK_REMOVE 2

/**
 * A mission can root a robot with "move speed bonus" 0.01 or less: a boss on its platform, a target, a
 * scene. Its bot still tries to walk and says it is stuck, but it stands where the mission wants it.
 */
stock bool Stuck_Rooted(float speed)
{
	return speed < STUCK_SLOWEST;
}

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

/**
 * At a spot where the map held another robot before (#2085): moved as soon as its own bot says it
 * is stuck. Only the first move; after that Stuck_Decide goes on.
 */
stock int Stuck_KnownDecide(int still, int reports, int moves, bool worker, bool patient)
{
	return !worker && !patient && moves == 0 && reports > 0 && still >= STUCK_KNOWN_AFTER ? STUCK_MOVE : STUCK_LEAVE;
}

/**
 * The same in a boss fight of a Machine Attacks map (#1873), where a robot is never moved. `seconds`:
 * how long its own bot says it is stuck. `keep`: a boss, a giant or a helper of the map's story.
 */
stock int Stuck_BossDecide(int seconds, bool keep, bool patient)
{
	return !keep && seconds >= Stuck_Wait(true, patient) ? STUCK_REMOVE : STUCK_LEAVE;
}

/**
 * A robot that waits behind a shut door for a later room walks against it, and its bot says it is stuck
 * (#5434). `level`: how far above or below the place of the boss a robot is still in its room, 0: anywhere.
 */
stock bool Stuck_LaterRoom(float height, float place, int level)
{
	return level > 0 && (height > place + level || height < place - level);
}

/**
 * Moves that count for a robot (#3209). `here`: how often it was moved away from the place it is at now;
 * `away`: it got far from where it was put, so its other moves are forgotten.
 */
stock int Stuck_Moves(int moves, int here, bool away)
{
	return away || here > moves ? here : moves;
}

/** How far ahead the new spot is at least, for a robot that walked back `times` times (#3209). */
stock int Stuck_NearUnits(int times)
{
	return STUCK_NEAR + times * STUCK_FURTHER;
}
