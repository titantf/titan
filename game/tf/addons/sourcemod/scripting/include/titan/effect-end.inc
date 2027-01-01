// Ends an effect together with its sparks (titantf/titan#4448).
//
// Many Unusual effects have sparks that never fade: the game removes them only when it is told to while it draws
// them. RemoveEntity() only stops new sparks, so the old ones stay in the air until the map ends. A game removes
// all sparks of an effect at once when the effect stops in the same update in which it comes back into view. So:
// hide the effect from everybody, then send it to everybody stopped, then remove it. That also reaches players who
// lost sight of it long ago.
#if defined _titan_effect_end_included
 #endinput
#endif
#define _titan_effect_end_included

#include <sdktools>
#include <titan/common/entity>

/** The name of an effect that is ending: nobody has to look after it any more. */
#define EFFECT_END_NAME "titan_ending"
/** Seconds it is hidden, and then seconds it is sent stopped: enough updates for a player with a bad connection. */
#define EFFECT_END_STEP 0.5

enum struct EffectEnding
{
	int ref;
	bool stopped; // false: hidden from everybody, true: sent to everybody
}

static ArrayList s_hEffectsEnding;
static int s_iEffectsEnded;
static int s_iEffectsOverTick = -1; // when the map ended: the game removes everything in that tick

/** Ends `entity`, an info_particle_system, and its sparks. It leaves its parent at once and is gone after a second. */
stock void Titan_EndEffect(int entity)
{
	if (!Titan_IsValidEnt(entity) || EffectEnd_Is(entity))
	{
		return;
	}
	if (GetGameTickCount() == s_iEffectsOverTick)
	{
		RemoveEntity(entity);
		return;
	}
	s_iEffectsEnded++;
	if (!EffectEnd_Room())
	{
		RemoveEntity(entity);
		return;
	}
	if (s_hEffectsEnding == null)
	{
		s_hEffectsEnding = new ArrayList(sizeof(EffectEnding));
	}
	DispatchKeyValue(entity, "targetname", EFFECT_END_NAME);
	AcceptEntityInput(entity, "ClearParent");
	EffectEnding ending;
	ending.ref = EntIndexToEntRef(entity);
	s_hEffectsEnding.PushArray(ending);
	EffectEnd_Send(entity, false);
	RequestFrame(Titan_Frame_EffectEnd, ending.ref);
	CreateTimer(EFFECT_END_STEP, Titan_Timer_EffectEnd, ending.ref, TIMER_REPEAT);
}

/** Titan_EndEffect() after `seconds`. */
stock void Titan_EndEffectIn(int entity, float seconds)
{
	if (Titan_IsValidEnt(entity))
	{
		CreateTimer(seconds, Titan_Timer_EndEffect, EntIndexToEntRef(entity), TIMER_FLAG_NO_MAPCHANGE);
	}
}

/** Ends every effect on `parent`, also those on something that is on it. Call it before `parent` goes. */
stock void Titan_EndEffectsUnder(int parent)
{
	int effect = -1;
	while ((effect = FindEntityByClassname(effect, "info_particle_system")) != -1)
	{
		int above = effect;
		for (int level = 0; level < 3; level++)
		{
			above = GetEntPropEnt(above, Prop_Send, "moveparent");
			if (above == -1)
			{
				break;
			}
			if (above == parent)
			{
				Titan_EndEffect(effect);
				break;
			}
			// SourceMod reads nothing from a player who has left, though the entity is still there.
			if (above > 0 && above <= MaxClients && !IsClientConnected(above))
			{
				break;
			}
		}
	}
}

/** OnPluginEnd: no timer runs any more, so what is ending goes now. */
stock void Titan_EndEffectsNow()
{
	if (s_hEffectsEnding == null)
	{
		return;
	}
	for (int i = 0; i < s_hEffectsEnding.Length; i++)
	{
		int entity = EntRefToEntIndex(s_hEffectsEnding.Get(i, EffectEnding::ref));
		if (entity > MaxClients)
		{
			RemoveEntity(entity);
		}
	}
	s_hEffectsEnding.Clear();
}

/** OnMapEnd: one log line with how many effects ended and how many are left. */
stock void Titan_EffectsLogMap()
{
	if (s_iEffectsEnded > 0)
	{
		int left = 0, effect = -1;
		while ((effect = FindEntityByClassname(effect, "info_particle_system")) != -1)
		{
			left++;
		}
		LogMessage("effects: %d ended with their sparks on this map, %d effects of all kinds at map end", s_iEffectsEnded, left);
	}
	s_iEffectsEnded = 0;
	s_iEffectsOverTick = GetGameTickCount();
	if (s_hEffectsEnding != null)
	{
		s_hEffectsEnding.Clear();
	}
}

/**
 * Seconds after teamplay_round_win at which effects have to end: the game removes every effect when the next round
 * starts, and their sparks would stay. That is 5 seconds later in MvM, else after mp_bonusroundtime.
 */
stock float Titan_EffectsRoundEnd()
{
	float wait = 5.0;
	ConVar bonus = FindConVar("mp_bonusroundtime");
	if (GameRules_GetProp("m_bPlayingMannVsMachine") == 0 && bonus != null && bonus.FloatValue > wait)
	{
		wait = bonus.FloatValue;
	}
	return wait - 2.0;
}

public Action Titan_Timer_EndEffect(Handle timer, int ref)
{
	Titan_EndEffect(EntRefToEntIndex(ref));
	return Plugin_Stop;
}

public Action Titan_Timer_EffectEnd(Handle timer, int ref)
{
	int at = s_hEffectsEnding.FindValue(ref, EffectEnding::ref);
	if (at == -1)
	{
		return Plugin_Stop;
	}
	int entity = EntRefToEntIndex(ref);
	if (entity <= MaxClients)
	{
		s_hEffectsEnding.Erase(at);
		return Plugin_Stop;
	}
	if (s_hEffectsEnding.Get(at, EffectEnding::stopped))
	{
		s_hEffectsEnding.Erase(at);
		RemoveEntity(entity);
		return Plugin_Stop;
	}
	s_hEffectsEnding.Set(at, true, EffectEnding::stopped);
	AcceptEntityInput(entity, "Stop");
	EffectEnd_Send(entity, true);
	RequestFrame(Titan_Frame_EffectEnd, ref);
	return Plugin_Continue;
}

/** The game sets the flags of an effect again when its parent changes. */
public void Titan_Frame_EffectEnd(int ref)
{
	int at = s_hEffectsEnding.FindValue(ref, EffectEnding::ref), entity = EntRefToEntIndex(ref);
	if (at != -1 && entity > MaxClients)
	{
		EffectEnd_Send(entity, s_hEffectsEnding.Get(at, EffectEnding::stopped));
	}
}

/** Sends `entity` to everybody, past any SetTransmit hook, or to nobody. */
static stock void EffectEnd_Send(int entity, bool everybody)
{
	int flags = GetEdictFlags(entity) & ~(FL_EDICT_DONTSEND | FL_EDICT_ALWAYS | FL_EDICT_PVSCHECK);
	SetEdictFlags(entity, flags | (everybody ? FL_EDICT_ALWAYS : FL_EDICT_DONTSEND));
}

static stock bool EffectEnd_Is(int entity)
{
	char name[sizeof(EFFECT_END_NAME) + 1];
	GetEntPropString(entity, Prop_Data, "m_iName", name, sizeof(name));
	return StrEqual(name, EFFECT_END_NAME);
}

/** With few edicts free an effect goes at once. Counted once per tick: many effects end at the same moment. */
static stock bool EffectEnd_Room()
{
	static int tick = -1;
	static bool room;
	if (tick != GetGameTickCount())
	{
		tick = GetGameTickCount();
		room = Titan_CanSpawnEntity();
	}
	return room;
}