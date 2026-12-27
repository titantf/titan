// pets_tf2: in the special round "Single Player" of Slender Fortress a survivor plays as if alone: the mode sends them no
// other survivor. A pet beside one they cannot see would give that one away, so they see and hear no pet of the others
// either (titantf/titan#2965). Who is hidden from whom is the mode's rule (include/titan/slender.inc): it is read twice
// a second, and the hook of lowperf.sp, which the pets have only while such a round is on, uses the answer.

#include <titan/slender>

static bool s_Alone;                    // such a round is on
static bool s_Inside[MAXPLAYERS + 1];   // in the round: the others in it do not see them
static bool s_Escaped[MAXPLAYERS + 1];  // got out: sees everybody

/** OnPluginStart. */
void Alone_Init()
{
	CreateTimer(0.5, Timer_Alone, _, TIMER_REPEAT);
}

/** Some players do not see the pets of others now. */
bool Alone_On()
{
	return s_Alone;
}

/** This player is not to know of the pet of `owner`. */
bool Alone_Hides(int owner, int viewer)
{
	return s_Alone && owner != viewer && TitanSlender_Unseen(s_Inside[owner], s_Inside[viewer], s_Escaped[viewer]);
}

public Action Timer_Alone(Handle timer)
{
	bool on = TitanSlender_SinglePlayer();
	if (!on && !s_Alone)
		return Plugin_Continue;
	int inside = 0;
	for (int i = 1; i <= MaxClients; i++)
	{
		s_Inside[i] = on && IsClientInGame(i) && !SF2_IsClientEliminated(i);
		s_Escaped[i] = s_Inside[i] && SF2_DidClientEscape(i);
		inside += s_Inside[i] ? 1 : 0;
	}
	if (on == s_Alone)
		return Plugin_Continue;
	s_Alone = on;
	LowPerf_HookAll();
	if (on)
		LogMessage("[pets] Single Player round: its %d players see only their own pet", inside);
	return Plugin_Continue;
}
