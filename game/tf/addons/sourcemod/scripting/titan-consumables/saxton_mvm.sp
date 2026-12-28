// titan-consumables: the Saxton Hale Egg in Mann vs. Machine (titantf/titan#288).
// A bot of our own cannot join a mission, so he takes the place of one robot of
// the wave: the nearest plain robot that has left its spawn. He stays that robot
// for TF2: he keeps its icon and its cash, the wave waits for him, and his death
// takes one robot off the wave bar. He fights for the robots, only with his
// fists, and leaves the bomb alone. Everything else is saxton.sp.

#define SAXTON_MVM_NO_BOMB 400 // attribute: cannot pick up the intelligence
#define SAXTON_MVM_SETTLED 1.0 // seconds after a robot's spawn: by then TF2 has put its spawn shield on

static int s_iSaxtonRobot;          // userid of the robot he took the place of, 0 none
static char s_sSaxtonRobotName[MAX_NAME_LENGTH];
static float s_flSaxtonSpawned[MAXPLAYERS + 1]; // GetGameTime() of everybody's last spawn

void SaxtonMvm_Init()
{
	HookEvent("player_spawn", SaxtonMvm_OnSpawn);
}

public void SaxtonMvm_OnSpawn(Event event, const char[] eventName, bool dontBroadcast)
{
	s_flSaxtonSpawned[GetClientOfUserId(event.GetInt("userid"))] = GetGameTime();
}

/** A mission is loaded, also one of Attack on Teufort on a normal map. */
bool SaxtonMvm_Here()
{
	return Gamemode_PlayingMvM();
}

/** Refusals before the consume: the egg is not spent. */
bool SaxtonMvm_CheckUsable(int client)
{
	if (SaxtonMvm_Pick(client) != 0)
	{
		return true;
	}
	Titan_PrintPlain(client, "\x07FF4040Saxton Hale takes the place of a robot: use this during a wave, once robots have left their spawn. The item was not consumed.");
	return false;
}

/** The nearest robot he can take the place of, 0 when none. */
int SaxtonMvm_Pick(int client)
{
	if (GameRules_GetRoundState() != RoundState_RoundRunning)
	{
		return 0;
	}
	float pos[3], other[3], best = -1.0;
	int found = 0;
	GetClientAbsOrigin(client, pos);
	for (int robot = 1; robot <= MaxClients; robot++)
	{
		if (robot == client || !SaxtonMvm_Fits(robot))
		{
			continue;
		}
		GetClientAbsOrigin(robot, other);
		float distance = GetVectorDistance(pos, other, true);
		if (found == 0 || distance < best)
		{
			found = robot;
			best = distance;
		}
	}
	return found;
}

/**
 * A plain fighting robot in the field. Not a giant, sentry buster or Legend (all
 * mini bosses), not a charged robot of titan-mvm, not one with the bomb, not one
 * still protected in its spawn, and not a class others depend on or cannot see.
 */
static bool SaxtonMvm_Fits(int robot)
{
	if (!IsClientInGame(robot) || !IsFakeClient(robot) || IsClientSourceTV(robot) || IsClientReplay(robot)
		|| !IsPlayerAlive(robot) || GetClientTeam(robot) == Titan_HumanTeam())
	{
		return false;
	}
	if (GetGameTime() - s_flSaxtonSpawned[robot] < SAXTON_MVM_SETTLED)
	{
		return false; // in its spawn, but the shield below is not on yet
	}
	TFClassType class = TF2_GetPlayerClass(robot);
	if (class == TFClass_Medic || class == TFClass_Engineer || class == TFClass_Spy)
	{
		return false;
	}
	if (GetEntProp(robot, Prop_Send, "m_bIsMiniBoss") != 0 || GetEntPropEnt(robot, Prop_Send, "m_hItem") > MaxClients
		|| TF2_IsPlayerInCondition(robot, TFCond_UberchargedHidden) || Titan_RobotKind(robot) != TITAN_KIND_NONE)
	{
		return false;
	}
	char model[PLATFORM_MAX_PATH];
	GetClientModel(robot, model, sizeof(model));
	return StrContains(model, "buster", false) == -1;
}

/** `robot` becomes a Heavy without the wave's attributes and orders; saxton.sp makes him Saxton Hale. */
void SaxtonMvm_Take(int robot)
{
	s_iSaxtonRobot = GetClientUserId(robot);
	GetClientName(robot, s_sSaxtonRobotName, sizeof(s_sSaxtonRobotName));
	if (TF2_GetPlayerClass(robot) != TFClass_Heavy)
	{
		char icon[64];
		if (HasEntProp(robot, Prop_Send, "m_iszClassIcon"))
		{
			GetEntPropString(robot, Prop_Send, "m_iszClassIcon", icon, sizeof(icon));
		}
		TF2_SetPlayerClass(robot, TFClass_Heavy, false, true);
		TF2_RegeneratePlayer(robot);
		SaxtonMvm_SetIcon(robot, icon); // the wave bar counts a dead robot by its icon
	}
	TF2Attrib_RemoveAll(robot);
	TF2Attrib_SetByDefIndex(robot, SAXTON_MVM_NO_BOMB, 1.0);
	// As titan-legends does it (mvm-boss.sp): no orders of the wave (9226), no squad, no mission, ignore the bomb (131072).
	// Also no AlwaysCrit (512), and the wave's weapon rule becomes melee only (1).
	SetVariantString("if (self.IsBotOfType(1337)) { self.RemoveBotAttribute(9738); self.AddBotAttribute(131072); try { self.ClearAllWeaponRestrictions(); self.AddWeaponRestriction(1) } catch (e) {} try { self.LeaveSquad() } catch (e) {} self.SetMission(0, true) }");
	AcceptEntityInput(robot, "RunScriptCode");
}

/** SourceMod cannot write the game's own strings, the map script can. */
static void SaxtonMvm_SetIcon(int robot, const char[] icon)
{
	for (int i = 0; icon[i] != '\0'; i++)
	{
		if (!IsCharAlpha(icon[i]) && !IsCharNumeric(icon[i]) && icon[i] != '_' && icon[i] != '-')
		{
			return; // no name of an icon: nothing of it goes into a script
		}
	}
	if (icon[0] == '\0')
	{
		return;
	}
	char code[160];
	FormatEx(code, sizeof(code), "NetProps.SetPropString(self, \"m_PlayerClass.m_iszClassIcon\", \"%s\")", icon);
	SetVariantString(code);
	AcceptEntityInput(robot, "RunScriptCode");
}

/** He is a robot of the wave, not a guest bot of titan-legends. */
bool SaxtonMvm_Is(int client)
{
	return s_iSaxtonRobot != 0 && client != 0 && GetClientOfUserId(s_iSaxtonRobot) == client;
}

/**
 * He still fights. False, and the robot is let go, when a Legend Egg turned it
 * into a Legend (a mini boss: titan-legends' attributes stay), or when TF2 took
 * the robot out of the wave without a death.
 */
bool SaxtonMvm_Still(int client)
{
	if (GetEntProp(client, Prop_Send, "m_bIsMiniBoss") != 0)
	{
		SaxtonMvm_Yield(client);
		return false;
	}
	if (!IsPlayerAlive(client) || GetClientTeam(client) == Titan_HumanTeam())
	{
		SaxtonMvm_Release(client, false);
		return false;
	}
	return true;
}

static void SaxtonMvm_Yield(int client)
{
	s_iSaxtonRobot = 0;
	SDKUnhook(client, SDKHook_OnTakeDamageAlive, World_OnBossDamage);
}

/**
 * What made the robot Saxton Hale goes: TF2 uses the same bot again for a later
 * robot. `kill`: he leaves alive, so the robot dies as one that fell off the map,
 * and the wave no longer waits for it. After a lost wave TF2 clears its robots.
 */
void SaxtonMvm_Release(int client, bool kill)
{
	SaxtonMvm_Yield(client);
	TF2Attrib_RemoveAll(client);
	SetClientName(client, s_sSaxtonRobotName);
	if (!kill || !IsPlayerAlive(client) || GameRules_GetRoundState() != RoundState_RoundRunning)
	{
		return;
	}
	SDKHooks_TakeDamage(client, 0, 0, float(GetClientHealth(client)) * 10.0);
	if (IsPlayerAlive(client))
	{
		ForcePlayerSuicide(client);
	}
}

/** Map end: every client leaves, so only the state goes. */
void SaxtonMvm_Forget()
{
	s_iSaxtonRobot = 0;
}
