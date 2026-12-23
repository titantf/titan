// A giant's weapon in a player's hands keeps the sounds it had on the giant
// (titantf/titan#1520), for the player and for everyone nearby.
//
// TF2 picks a weapon's sounds by the weapon's own team number, on the server
// and on every player's PC, the shooter's included. A giant robot's weapon
// counts as team 4 there and gets TF2's giant sounds. A picked up weapon with
// that number does too: they play in place of the normal ones, never on top.
// Its owner's team stays the one that counts for damage, rockets, colours and
// skins.
//
// Nothing here starts or stops a sound. The minigun's loop is TF2's own, on
// each player's PC: it ends with the spin, a switch, a drop, a death, a break
// and the map, like any minigun's.
#if defined _titan_giant_sounds_included
 #endinput
#endif
#define _titan_giant_sounds_included

#include <sdktools>
#include <sdkhooks>
#include <titan/giant-sounds-rules>

static int s_iGiantSoundWeapon[MAXPLAYERS + 1] = { INVALID_ENT_REFERENCE, ... };
static TitanGiantSounds s_GiantSounds[MAXPLAYERS + 1];
static bool s_bGiantSoundHooked[MAXPLAYERS + 1];

/** Map start: TF2 loads these itself only for a mission with giants. Logs what is ready. */
stock void TitanGiantSounds_Precache()
{
	int ready = 0;
	for (int i = 0; i < sizeof(TITAN_GIANT_SOUND_LIST); i++)
	{
		if (PrecacheScriptSound(TITAN_GIANT_SOUND_LIST[i]))
		{
			ready++;
		}
		else
		{
			LogError("TF2 has no sound %s", TITAN_GIANT_SOUND_LIST[i]);
		}
	}
	LogMessage("giant weapon sounds: %d of %d ready, for %d miniguns and %d rocket launchers", ready,
		sizeof(TITAN_GIANT_SOUND_LIST), sizeof(TITAN_GIANT_MINIGUNS), sizeof(TITAN_GIANT_ROCKETS));
}

/**
 * The player carries `weapon`, drawn at `scale` on the robot it came from: a
 * giant's plays its giant sounds if TF2 has any. `picked`: just taken, so the
 * server log gets one line.
 */
stock void TitanGiantSounds_Carry(int client, int weapon, int defindex, float scale, bool picked)
{
	TitanGiantSounds_Forget(client);
	TitanGiantSounds sounds = Titan_GiantSoundsHeld(defindex, scale);
	if (sounds == TitanGiantSounds_None)
	{
		return;
	}
	s_iGiantSoundWeapon[client] = EntIndexToEntRef(weapon);
	s_GiantSounds[client] = sounds;
	s_bGiantSoundHooked[client] = SDKHookEx(client, SDKHook_PostThink, TitanGiantSounds_OnPostThink)
		&& SDKHookEx(client, SDKHook_PostThinkPost, TitanGiantSounds_OnPostThinkPost);
	TitanGiantSounds_SetTeam(client, weapon, false);
	if (picked)
	{
		LogMessage("giant weapon sounds on \"%L\": item %d plays the giant %s", client, defindex,
			sounds == TitanGiantSounds_Minigun ? "minigun" : "rocket launcher");
	}
}

/** The player no longer carries the weapon (lost, resupply, map end, disconnect, plugin end): it sounds normal again. */
stock void TitanGiantSounds_Forget(int client)
{
	if (client < 1 || client > MaxClients)
	{
		return;
	}
	int weapon = EntRefToEntIndex(s_iGiantSoundWeapon[client]);
	s_iGiantSoundWeapon[client] = INVALID_ENT_REFERENCE;
	s_GiantSounds[client] = TitanGiantSounds_None;
	if (!IsClientInGame(client))
	{
		s_bGiantSoundHooked[client] = false;
		return;
	}
	if (weapon != INVALID_ENT_REFERENCE)
	{
		TitanGiantSounds_SetTeam(client, weapon, false);
	}
	if (s_bGiantSoundHooked[client])
	{
		SDKUnhook(client, SDKHook_PostThink, TitanGiantSounds_OnPostThink);
		SDKUnhook(client, SDKHook_PostThinkPost, TitanGiantSounds_OnPostThinkPost);
		s_bGiantSoundHooked[client] = false;
	}
}

/** Before the server runs the player's shot. */
public void TitanGiantSounds_OnPostThink(int client)
{
	TitanGiantSounds_Think(client, true);
}

/** After it, and before anything goes out to the players. */
public void TitanGiantSounds_OnPostThinkPost(int client)
{
	TitanGiantSounds_Think(client, false);
}

static void TitanGiantSounds_Think(int client, bool firing)
{
	int weapon = EntRefToEntIndex(s_iGiantSoundWeapon[client]);
	if (weapon == INVALID_ENT_REFERENCE)
	{
		TitanGiantSounds_Forget(client);
		return;
	}
	TitanGiantSounds_SetTeam(client, weapon, firing);
}

static void TitanGiantSounds_SetTeam(int client, int weapon, bool firing)
{
	int team = Titan_GiantSoundTeam(s_GiantSounds[client], s_iGiantSoundWeapon[client] != INVALID_ENT_REFERENCE,
		firing, GetClientTeam(client));
	if (GetEntProp(weapon, Prop_Send, "m_iTeamNum") != team)
	{
		SetEntProp(weapon, Prop_Send, "m_iTeamNum", team);
	}
}
