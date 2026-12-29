// Slender Fortress for our own plugins: the round state by name and who is in
// the round (#1731, #1732, #2601). The natives come from disabled/slender/sf2
// (game/server/plugins/slender), whose own include pulls in the whole mode, so
// the few we use are declared here. scripts/game/slender-include.test.ts
// compares the round states with that include, so an update can't shift them.
//
// Every native is optional: call TitanSlender_MarkOptional() in AskPluginLoad2.
#if defined _titan_slender_included
 #endinput
#endif
#define _titan_slender_included

/** SF2RoundState of sf2.inc. */
enum TitanSlenderRound
{
	TitanSlender_Invalid = -1,
	TitanSlender_Waiting = 0,     // waiting for players
	TitanSlender_Intro = 1,       // the intro of the players in the round
	TitanSlender_Grace = 2,       // the round runs, the boss is not out yet
	TitanSlender_Active = 3,      // the round runs
	TitanSlender_Escape = 4,      // the round runs, the exit is open
	TitanSlender_Outro = 5        // a team won, the next round follows
};

/** SPECIALROUND_SINGLEPLAYER of sf2.inc: the players in the round do not see each other. */
#define TITAN_SLENDER_SINGLE_PLAYER 38

native bool SF2_IsRunning();
native int SF2_GetRoundState();
native bool SF2_IsClientEliminated(int client);
native bool SF2_IsClientInGhostMode(int client);
native bool SF2_IsClientProxy(int client);
native bool SF2_DidClientEscape(int client);
native bool SF2_IsClientInDeathCam(int client);
native int SF2_IsInSpecialRound(int specialRound);
native int SF2_GetMaxBossCount();
native int SF2_BossIndexToEntIndex(int bossIndex);
native bool SF2_IsBoxingMap();
native void SF2_GetBossName(int bossIndex, char[] buffer, int bufferLen);
native bool SF2_GetBossProfileString(const char[] profile, const char[] key, char[] buffer, int bufferLen, const char[] defaultValue="");

stock void TitanSlender_MarkOptional()
{
	MarkNativeAsOptional("SF2_IsRunning");
	MarkNativeAsOptional("SF2_GetRoundState");
	MarkNativeAsOptional("SF2_IsClientEliminated");
	MarkNativeAsOptional("SF2_IsClientInGhostMode");
	MarkNativeAsOptional("SF2_IsClientProxy");
	MarkNativeAsOptional("SF2_DidClientEscape");
	MarkNativeAsOptional("SF2_IsClientInDeathCam");
	MarkNativeAsOptional("SF2_IsInSpecialRound");
	MarkNativeAsOptional("SF2_GetMaxBossCount");
	MarkNativeAsOptional("SF2_BossIndexToEntIndex");
	MarkNativeAsOptional("SF2_IsBoxingMap");
	MarkNativeAsOptional("SF2_GetBossName");
	MarkNativeAsOptional("SF2_GetBossProfileString");
}

/** The mode's plugin is loaded and runs this map. */
stock bool TitanSlender_IsRunning()
{
	return GetFeatureStatus(FeatureType_Native, "SF2_IsRunning") == FeatureStatus_Available
		&& GetFeatureStatus(FeatureType_Native, "SF2_DidClientEscape") == FeatureStatus_Available
		&& SF2_IsRunning();
}

stock TitanSlenderRound TitanSlender_Round()
{
	return TitanSlender_IsRunning() ? view_as<TitanSlenderRound>(SF2_GetRoundState()) : TitanSlender_Invalid;
}

/** The players of the round are out there: items work and players can still join them. */
stock bool TitanSlender_RoundRuns(TitanSlenderRound state)
{
	return state == TitanSlender_Grace || state == TitanSlender_Active || state == TitanSlender_Escape;
}

/**
 * Out through the exit, so there is nothing left to play until the next round. Still so in the
 * outro, when the win is paid. The mode forgets it when the next round starts.
 */
stock bool TitanSlender_Finished(TitanSlenderRound state, bool escaped)
{
	return escaped && (TitanSlender_RoundRuns(state) || state == TitanSlender_Outro);
}

/** The special round "Single Player" is on (#2965). */
stock bool TitanSlender_SinglePlayer()
{
	return TitanSlender_IsRunning()
		&& GetFeatureStatus(FeatureType_Native, "SF2_IsInSpecialRound") == FeatureStatus_Available
		&& SF2_IsInSpecialRound(TITAN_SLENDER_SINGLE_PLAYER) != 0;
}

/**
 * In that round, does another player not see this one? The rule of the mode's own
 * Hook_ClientSetTransmit: those in the round do not see each other, and who got
 * out, was caught or waits sees them all. `inRound`: not eliminated.
 */
stock bool TitanSlender_Unseen(bool inRound, bool viewerInRound, bool viewerEscaped)
{
	return inRound && viewerInRound && !viewerEscaped;
}

/** The round state for a log line. */
stock void TitanSlender_RoundName(TitanSlenderRound state, char[] out, int maxlen)
{
	switch (state)
	{
		case TitanSlender_Waiting: strcopy(out, maxlen, "waiting");
		case TitanSlender_Intro: strcopy(out, maxlen, "intro");
		case TitanSlender_Grace: strcopy(out, maxlen, "grace");
		case TitanSlender_Active: strcopy(out, maxlen, "active");
		case TitanSlender_Escape: strcopy(out, maxlen, "escape");
		case TitanSlender_Outro: strcopy(out, maxlen, "outro");
		default: strcopy(out, maxlen, "invalid");
	}
}

/**
 * Does this player count for RED? In the round or already out through the exit
 * (who escapes becomes a ghost on RED); never the waiting, caught, ghost and
 * proxy players. `deathCam`: the boss has this player and the mode shows it, they
 * die when it ends. The mode's own win check leaves them out too (#3226).
 */
stock bool TitanSlender_Counts(bool red, bool eliminated, bool ghost, bool proxy, bool escaped, bool deathCam)
{
	return red && !eliminated && !proxy && (escaped || (!ghost && !deathCam));
}

/**
 * TitanSlender_Counts for a player in game. Without the mode's plugin: RED.
 * `dying`: asked at the player's own death. The boss kills at the end of the death
 * cam, while the player is still in it: a death in the round (#3291).
 */
stock bool TitanSlender_InRound(int client, bool dying = false)
{
	bool red = GetClientTeam(client) == 2;
	if (!TitanSlender_IsRunning())
	{
		return red;
	}
	bool deathCam = !dying && GetFeatureStatus(FeatureType_Native, "SF2_IsClientInDeathCam") == FeatureStatus_Available
		&& SF2_IsClientInDeathCam(client);
	return TitanSlender_Counts(red, SF2_IsClientEliminated(client), SF2_IsClientInGhostMode(client),
		SF2_IsClientProxy(client), SF2_DidClientEscape(client), deathCam);
}

/**
 * Did this player win the round? Only RED can: who got out or lived to the end.
 * When the boss gets everybody the game says BLU won, but BLU are the players
 * who were caught or wait for the next round.
 */
stock bool TitanSlender_Won(int winner, bool inRound)
{
	return winner == 2 && inRound;
}

/** Law codes the players in a Slender round can do: pages, the exit, surviving. */
stock bool TitanSlender_GoalCode(const char[] code)
{
	return StrEqual(code, "sf_finditem") || StrEqual(code, "sf_escape") || StrEqual(code, "win_round");
}
