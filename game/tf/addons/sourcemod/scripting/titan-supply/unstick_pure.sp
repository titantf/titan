// titan-supply: the pure part of getting a player out of a supply that spawned
// on them (util.sp, Util_UnstickPlayers): which places to try, nearest first.
// Included by titan-supply.sp before globals.sp and by
// tests/test-titan-supply.sp. Needs nothing.

#define UNSTICK_WAYS 9 // eight sides, then up
#define UNSTICK_STEP 10.0
#define UNSTICK_STEPS 12 // up to 120 units away: a supply and a player fit in that
#define UNSTICK_TRIES (UNSTICK_WAYS * UNSTICK_STEPS)
#define UNSTICK_LIFT 10.0 // over a step or a slope beside the player

/** Where try 0 to UNSTICK_TRIES - 1 is, from where the player stands. */
void Unstick_Move(int attempt, float move[3])
{
	float away = UNSTICK_STEP * float(attempt / UNSTICK_WAYS + 1);
	int way = attempt % UNSTICK_WAYS;
	move[0] = 0.0;
	move[1] = 0.0;
	if (way == UNSTICK_WAYS - 1)
	{
		move[2] = away;
		return;
	}
	float turn = DegToRad(90.0 + 45.0 * float(way)); // +Y first
	move[0] = Cosine(turn) * away;
	move[1] = Sine(turn) * away;
	move[2] = UNSTICK_LIFT;
}
