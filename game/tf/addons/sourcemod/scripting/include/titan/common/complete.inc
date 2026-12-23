// The moment a player reaches a goal (#1516): sound and one chat line at once,
// before the server has answered. One set of functions for challenges,
// contracts and team contracts; each plugin keeps its own list.
//
//   Titan_GoalReached    the goal is reached on this server: tell the player now.
//                        Never name a reward here, the server has not given it yet.
//   Titan_GoalConfirmed  the server says it is complete: true when the player
//                        already heard the sound, so it plays once.
//   Titan_GoalRefused    the server counted less: the goal may be reached again.
//   Titan_GoalReset      OnClientDisconnect.
//
// `key` is the id of one run (user challenge id, contract run id): it goes in
// the log with the seconds until the answer, so it must hold no player name.
#if defined _titan_common_complete_included
 #endinput
#endif
#define _titan_common_complete_included

#include <titan/common/chat>

/** No answer after this many seconds: say that the server is slow. */
#define TITAN_GOAL_SLOW   6.0
/** Goals reached within this time share one sound. */
#define TITAN_GOAL_SOUND  0.5
/** Titan_GoalsWaiting leaves out goals older than this: their answer went missing. */
#define TITAN_GOAL_FORGET 60.0
/** Confirmed: a late reload of old progress can't announce it again. */
#define TITAN_GOAL_DONE   -1.0

/** key -> engine time the goal was reached, or TITAN_GOAL_DONE. */
static StringMap s_TitanGoals[MAXPLAYERS + 1];
static float s_TitanGoalSound[MAXPLAYERS + 1];

/**
 * Tell `client` that they reached the goal of `key`: `sound` ("" = none) and the
 * chat line `format`. `name` is for the line about a slow server.
 * False when this goal was announced before.
 */
stock bool Titan_GoalReached(int client, const char[] key, const char[] name, const char[] sound, const char[] format, any ...)
{
	if (client < 1 || client > MaxClients || !IsClientInGame(client) || IsFakeClient(client))
	{
		return false;
	}
	if (s_TitanGoals[client] == null)
	{
		s_TitanGoals[client] = new StringMap();
	}
	float now = GetEngineTime();
	if (!s_TitanGoals[client].SetValue(key, now, false))
	{
		return false;
	}
	if (sound[0] != '\0' && (s_TitanGoalSound[client] == 0.0 || now - s_TitanGoalSound[client] >= TITAN_GOAL_SOUND))
	{
		s_TitanGoalSound[client] = now;
		EmitSoundToClient(client, sound);
	}
	char text[254];
	VFormat(text, sizeof(text), format, 6);
	Titan_PrintToChat(client, "%s", text);
	LogMessage("Goal reached: %s", key);

	DataPack pack;
	CreateDataTimer(TITAN_GOAL_SLOW, Timer_TitanGoalSlow, pack);
	pack.WriteCell(GetClientUserId(client));
	pack.WriteString(key);
	pack.WriteString(name);
	return true;
}

/** The server confirmed `key`. True when Titan_GoalReached already told the player. */
stock bool Titan_GoalConfirmed(int client, const char[] key)
{
	float since;
	if (client < 1 || client > MaxClients || s_TitanGoals[client] == null || !s_TitanGoals[client].GetValue(key, since))
	{
		return false;
	}
	if (since != TITAN_GOAL_DONE)
	{
		LogMessage("Goal confirmed after %.1f s: %s", GetEngineTime() - since, key);
		s_TitanGoals[client].SetValue(key, TITAN_GOAL_DONE);
	}
	return true;
}

/** The server did not count enough for `key`: forget the goal, so it can be reached again. */
stock void Titan_GoalRefused(int client, const char[] key)
{
	if (Titan_GoalWaiting(client, key))
	{
		LogMessage("Goal not confirmed: %s", key);
		s_TitanGoals[client].Remove(key);
	}
}

/** The player was told about `key` and the server has not answered yet. */
stock bool Titan_GoalWaiting(int client, const char[] key)
{
	float since;
	return client >= 1 && client <= MaxClients && s_TitanGoals[client] != null
		&& s_TitanGoals[client].GetValue(key, since) && since != TITAN_GOAL_DONE;
}

/** Goals of `client` whose answer is still expected. */
stock int Titan_GoalsWaiting(int client)
{
	if (client < 1 || client > MaxClients || s_TitanGoals[client] == null)
	{
		return 0;
	}
	int waiting = 0;
	float now = GetEngineTime();
	StringMapSnapshot keys = s_TitanGoals[client].Snapshot();
	for (int i = 0; i < keys.Length; i++)
	{
		char key[64];
		float since;
		keys.GetKey(i, key, sizeof(key));
		if (s_TitanGoals[client].GetValue(key, since) && since != TITAN_GOAL_DONE && now - since < TITAN_GOAL_FORGET)
		{
			waiting++;
		}
	}
	delete keys;
	return waiting;
}

/** OnClientDisconnect. What the player did is in titan-api's local store and still goes out. */
stock void Titan_GoalReset(int client)
{
	delete s_TitanGoals[client];
	s_TitanGoalSound[client] = 0.0;
}

static stock Action Timer_TitanGoalSlow(Handle timer, DataPack pack)
{
	pack.Reset();
	int client = GetClientOfUserId(pack.ReadCell());
	char key[64], name[128];
	pack.ReadString(key, sizeof(key));
	pack.ReadString(name, sizeof(name));
	if (client > 0 && IsClientInGame(client) && Titan_GoalWaiting(client, key))
	{
		Titan_PrintToChat(client, "The server is slow. '%s' is saved and finishes when it answers. Nothing is lost.", name);
	}
	return Plugin_Stop;
}
