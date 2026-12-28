// titan-missions: the giant of destroy the nest (#1181, sidequest-nest.sp).
// When the clock runs out, a living wave robot of a class TF2 has a giant of
// comes out of the nest as that giant: TF2's own boss model, scale, health and
// slower walk.

/** A living wave robot that may turn giant: a class TF2 has a giant of, not a giant (or buster) yet, and without the bomb, which would jump with it (#3890). */
static int SideQuestNest_PickRobot()
{
	int picks[MAXPLAYERS];
	int count = 0;
	int enemy = SideQuest_Enemy(g_iSqTeam);
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client) && IsFakeClient(client) && !g_bSqBot[client] && IsPlayerAlive(client)
			&& GetClientTeam(client) == enemy && GetEntProp(client, Prop_Send, "m_bIsMiniBoss") == 0
			&& GetEntPropEnt(client, Prop_Send, "m_hItem") == -1
			&& SideQuest_NestGiantHealth(view_as<int>(TF2_GetPlayerClass(client))) > 0)
		{
			picks[count++] = client;
		}
	}
	return count == 0 ? 0 : picks[GetRandomInt(0, count - 1)];
}

/** Does a giant's hull fit at `at`? */
static bool SideQuestNest_GiantFits(const float at[3])
{
	float mins[3] = { -42.0, -42.0, 0.0 };
	float maxs[3] = { 42.0, 42.0, 145.0 };
	TR_TraceHullFilter(at, at, mins, maxs, MASK_PLAYERSOLID, SideQuestNest_NotPlayers);
	return !TR_DidHit();
}

/**
 * The clock ran out: a wave robot comes out of the nest at `spot` as TF2's
 * giant of its class, in place of the `teleporter` (killed, -1 for none).
 * False when no robot could.
 */
bool SideQuestNest_Giant(int teleporter, const float spot[3])
{
	int robot = SideQuestNest_PickRobot();
	if (robot == 0)
	{
		return false;
	}
	int cls = view_as<int>(TF2_GetPlayerClass(robot));
	float at[3];
	at[0] = spot[0];
	at[1] = spot[1];
	at[2] = spot[2] + 24.0;
	if (teleporter != -1)
	{
		AcceptEntityInput(teleporter, "Kill"); // the giant takes its place
	}
	if (SideQuestNest_GiantFits(at))
	{
		float zero[3];
		TeleportEntity(robot, at, NULL_VECTOR, zero);
	}
	char name[16];
	char model[PLATFORM_MAX_PATH];
	Titan_ClassName(view_as<TFClassType>(cls), name, sizeof(name));
	if (cls == 4)
	{
		strcopy(name, sizeof(name), "demo"); // models/bots/demo_boss
	}
	FormatEx(model, sizeof(model), "models/bots/%s_boss/bot_%s_boss.mdl", name, name);
	PrecacheModel(model, true);
	SetVariantString(model);
	AcceptEntityInput(robot, "SetCustomModel");
	SetEntProp(robot, Prop_Send, "m_bUseClassAnimations", 1);
	char scale[16];
	FormatEx(scale, sizeof(scale), "%.2f 0", SQ_NEST_GIANT_SCALE);
	SetVariantString(scale);
	AcceptEntityInput(robot, "SetModelScale");
	SetEntProp(robot, Prop_Send, "m_bIsMiniBoss", 1);
	int health = SideQuest_NestGiantHealth(cls);
	char code[160];
	FormatEx(code, sizeof(code), "self.AddCustomAttribute(\"max health additive bonus\", %d, -1); self.AddCustomAttribute(\"move speed penalty\", 0.5, -1)",
		health - SideQuest_ClassHealth(cls));
	SetVariantString(code);
	AcceptEntityInput(robot, "RunScriptCode");
	SetEntityHealth(robot, health);
	EmitGameSoundToAll(SQ_NEST_SOUND, robot);
	LogMessage("Team contract nest: client %d came out of the nest as a giant (class %d, %d HP)", robot, cls, health);
	return true;
}
