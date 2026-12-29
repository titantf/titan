// titan-missions: the side quests' fake clients (#865), from Renown's
// sidequest_engineers.inc: friendly Engineers for "protect the Engineers" and
// the Civilian of the escort. Each is a fake client on the owner team with
// raised max health and an outline; the enemy team can shoot it. They are
// kicked when the quest ends, the map ends or the plugin unloads. In a PvP
// race (#1274) each team can have its own NPC: every slot keeps its team.

char g_sSqNpcNames[SQ_MAX_NPCS][] = { "Engineer A", "Engineer B", "Engineer C" };
int g_iSqNpcUserId[SQ_MAX_NPCS];
int g_iSqNpcMost[SQ_MAX_NPCS];    // max health
int g_iSqNpcCount;
int g_iSqNpcTeam[SQ_MAX_NPCS];    // the team it joined (g_iSqTeam at its spawn)
bool g_bSqNpcDown[SQ_MAX_NPCS];    // died once (instant respawn must not undo it)
bool g_bSqCivilianReady;          // the model file is on the server (checked after the config), and he comes on this map
char g_sSqNpcName[SQ_MAX_NPCS][MAX_NAME_LENGTH];
float g_flSqNpcWindowAt[SQ_MAX_NPCS];   // start of the current one-second damage window
float g_flSqNpcWindowHurt[SQ_MAX_NPCS]; // damage taken in that window

// The Civilian and the Engineers must not drop in the first seconds, also on
// x1000 servers where one hit does thousands of damage (#1091, from Renown #285):
// a short Uber at spawn, then at most a share of their max health a hit and a second (over 30 s in all).
// The Civilian is 1.25 times size, like Renown's Courier (renowntf/renown#87).
#define SQ_NPC_START_UBER 8.0
#define SQ_NPC_HURT_FLOOR 15.0
#define SQ_CIVILIAN_SCALE 1.25
/** The default of titan_sidequests_civilian_model (sidequest-state.sp). */
#define SQ_CIVILIAN_MODEL "models/player/civilian/civilian_engineer.mdl"
/** Old defaults a server's config may still name: a path that never existed, and the mesh without animations (#1591). */
static const char s_sSqOldCivilian[][] = { "models/player/civilian.mdl", "models/player/civilian/civilian.mdl" };

ConVar g_cvSqNpcHurtShare;
ConVar g_cvSqNpcHitShare;

void SideQuestNpc_Init()
{
	g_cvSqNpcHurtShare = CreateConVar("titan_sidequests_npc_damage_cap", "4", "Most damage the Civilian and the quest Engineers take a second, in percent of their max health (0 turns the cap off).", _, true, 0.0, true, 100.0);
	g_cvSqNpcHitShare = CreateConVar("titan_sidequests_npc_hit_cap", "10", "Most damage one hit does to the Civilian and the quest Engineers, in percent of their max health (0 turns the cap off).", _, true, 0.0, true, 100.0);
}

void SideQuestNpc_OnMapStart()
{
	g_iSqNpcCount = 0;
	for (int slot = 0; slot < SQ_MAX_NPCS; slot++)
	{
		g_iSqNpcUserId[slot] = 0;
	}
	g_bSqCivilianReady = false;
}

// The Civilian's skins: the titan content pack keeps them here (content-pack.txt).
#define SQ_CIVILIAN_MATERIALS "materials/models/player/civilian_vip"
/** A first join fetches his files one by one, about 7 seconds (#1690): he comes on one map in this many, and that many times as often there. */
#define SQ_CIVILIAN_MAPS 4
/** How much more often than its weight says the escort is drawn on this map. */
int g_iSqCivilianOften = 1;

/**
 * Team contracts run on this map, so the escort can be drawn (#4883). titan-modes names the mode only a
 * second after the config, too late for the download list: sm_servertype is read as well.
 */
static bool SideQuestNpc_ContractsRun()
{
	char blocked[512], type[64];
	g_cvSqBlocked.GetString(blocked, sizeof(blocked));
	QL_GetServerType(type, sizeof(type));
	return g_cvSqEnabled.BoolValue && !SideQuest_MapBlocked() && !SideQuest_IsBlocked(blocked, type, "");
}

/** After the server's config: is the Civilian's model on this server, and can he come on this map? */
void SideQuestNpc_CheckModel()
{
	char model[PLATFORM_MAX_PATH];
	g_cvSqCivilianModel.GetString(model, sizeof(model));
	for (int i = 0; i < sizeof(s_sSqOldCivilian); i++)
	{
		if (StrEqual(model, s_sSqOldCivilian[i], false))
		{
			// Not RestoreDefault: a convar keeps the default it was first made with until the
			// server process restarts, so after a plugin update that is still the old path.
			strcopy(model, sizeof(model), SQ_CIVILIAN_MODEL);
			g_cvSqCivilianModel.SetString(model);
			LogMessage("titan_sidequests_civilian_model named the old path %s, using %s", s_sSqOldCivilian[i], model);
			break;
		}
	}
	g_bSqCivilianReady = model[0] != '\0' && FileExists(model, true);
	if (g_bSqCivilianReady && !Titan_ModelAnimates(model))
	{
		LogError("titan_sidequests_civilian_model %s has no animations, it would T-pose: no escort contract on this server.", model);
		g_bSqCivilianReady = false;
	}
	if (g_bSqCivilianReady && !SideQuestNpc_ContractsRun())
	{
		g_bSqCivilianReady = false;
		LogMessage("Side quests: no Civilian on this map, team contracts do not run here.");
	}
	bool ours = StrContains(model, "models/player/civilian/", false) == 0; // TF2's own models cost no download
	g_iSqCivilianOften = ours ? SQ_CIVILIAN_MAPS : 1;
	if (g_bSqCivilianReady && ours && GetRandomInt(1, SQ_CIVILIAN_MAPS) != 1)
	{
		g_bSqCivilianReady = false;
		LogMessage("Side quests: no Civilian on this map, he comes on 1 map in %d.", SQ_CIVILIAN_MAPS);
	}
	if (g_bSqCivilianReady)
	{
		PrecacheModel(model, true);
		Titan_AddModelDownloads(model);
		Titan_AddFolderDownloads(SQ_CIVILIAN_MATERIALS);
	}
}

/** The client of slot `slot`, 0 when it is gone. */
int SideQuestNpc_Get(int slot)
{
	int userId = g_iSqNpcUserId[slot];
	return userId != 0 ? GetClientOfUserId(userId) : 0;
}

/** Alive, in game, still on its own team and not down once (instant respawn does not count). */
bool SideQuestNpc_Standing(int slot)
{
	if (g_bSqNpcDown[slot])
	{
		return false;
	}
	int bot = SideQuestNpc_Get(slot);
	return bot > 0 && IsClientInGame(bot) && IsPlayerAlive(bot) && GetClientTeam(bot) == g_iSqNpcTeam[slot];
}

/** The team slot `slot` joined. */
int SideQuestNpc_Team(int slot)
{
	return g_iSqNpcTeam[slot];
}

/** Raises TF2's own max health (so Medics and dispensers heal it up) and fills it. */
static void SideQuestNpc_SetHealth(int bot, int health)
{
	char code[128];
	int base = TF2_GetPlayerClass(bot) == TFClass_Medic ? 150 : 125; // the class's own max health
	FormatEx(code, sizeof(code), "self.AddCustomAttribute(\"max health additive bonus\", %d, -1)", health - base);
	SetVariantString(code);
	AcceptEntityInput(bot, "RunScriptCode");
	if (HasEntProp(bot, Prop_Data, "m_iMaxHealth"))
	{
		SetEntProp(bot, Prop_Data, "m_iMaxHealth", health);
	}
	SetEntityHealth(bot, health);
}

/**
 * Only the melee weapon stays, out of sight: without any weapon TF2 has no
 * animation to play and the body stands in its reference pose (#1591).
 */
static void SideQuestNpc_EmptyHands(int bot)
{
	for (int slot = 0; slot <= 5; slot++)
	{
		if (slot != TFWeaponSlot_Melee)
		{
			TF2_RemoveWeaponSlot(bot, slot);
		}
	}
	int melee = GetPlayerWeaponSlot(bot, TFWeaponSlot_Melee);
	if (melee == -1)
	{
		LogError("team contract: the Civilian has no melee weapon, it will not animate.");
		return;
	}
	SetEntPropEnt(bot, Prop_Send, "m_hActiveWeapon", melee);
	SetEntityRenderMode(melee, RENDER_TRANSCOLOR);
	SetEntityRenderColor(melee, 255, 255, 255, 0);
}

/**
 * Puts a fake client named `name` on the owner team at `spot` with `health`.
 * `civilian` dresses it as the Civilian; `cls` is its class (the Medic of
 * "revive the Medic", #1184). Returns the slot, or -1.
 */
int SideQuestNpc_Spawn(const char[] name, const float spot[3], int health, bool civilian, TFClassType cls = TFClass_Engineer)
{
	if (g_iSqNpcCount >= SQ_MAX_NPCS)
	{
		return -1;
	}
	int bot = CreateFakeClient(name);
	if (bot <= 0 || bot > MaxClients)
	{
		return -1;
	}
	g_bSqBot[bot] = true;
	// Bot name plugins rename fake clients as they join: keep the quest's name.
	SetClientName(bot, name);
	ChangeClientTeam(bot, g_iSqTeam);
	TF2_SetPlayerClass(bot, cls, false, true);
	TF2_RespawnPlayer(bot);
	if (civilian)
	{
		char model[PLATFORM_MAX_PATH];
		g_cvSqCivilianModel.GetString(model, sizeof(model));
		SideQuestNpc_EmptyHands(bot);
		SetVariantString(model);
		AcceptEntityInput(bot, "SetCustomModel");
		if (HasEntProp(bot, Prop_Send, "m_bUseClassAnimations"))
		{
			SetEntProp(bot, Prop_Send, "m_bUseClassAnimations", 1);
		}
		SetEntPropFloat(bot, Prop_Send, "m_flModelScale", SQ_CIVILIAN_SCALE);
	}
	float zero[3];
	TeleportEntity(bot, spot, NULL_VECTOR, zero);
	SideQuestNpc_SetHealth(bot, health);
	if (HasEntProp(bot, Prop_Send, "m_bGlowEnabled"))
	{
		SetEntProp(bot, Prop_Send, "m_bGlowEnabled", 1);
	}
	TF2_AddCondition(bot, TFCond_UberchargedCanteen, SQ_NPC_START_UBER);
	LogMessage("team contract: the %s starts with %.0f s of Uber", name, SQ_NPC_START_UBER);
	SDKHook(bot, SDKHook_OnTakeDamageAlive, SideQuestNpc_OnTakeDamage);
	int slot = g_iSqNpcCount++;
	g_iSqNpcUserId[slot] = GetClientUserId(bot);
	g_iSqNpcTeam[slot] = g_iSqTeam;
	g_bSqNpcDown[slot] = false;
	g_iSqNpcMost[slot] = health;
	g_flSqNpcWindowAt[slot] = 0.0;
	g_flSqNpcWindowHurt[slot] = 0.0;
	strcopy(g_sSqNpcName[slot], sizeof(g_sSqNpcName[]), name);
	CreateTimer(1.0, SideQuestNpc_KeepName, slot, TIMER_FLAG_NO_MAPCHANGE);
	return slot;
}

/** A second after the join, once more: some bot name plugins rename on a timer. */
public Action SideQuestNpc_KeepName(Handle timer, int slot)
{
	int bot = SideQuestNpc_Get(slot);
	if (bot > 0 && IsClientInGame(bot))
	{
		SetClientName(bot, g_sSqNpcName[slot]);
	}
	return Plugin_Stop;
}

/** The slot of fake client `bot`, -1 when it is not one of ours. */
static int SideQuestNpc_SlotOf(int bot)
{
	int userId = GetClientUserId(bot);
	for (int slot = 0; slot < g_iSqNpcCount; slot++)
	{
		if (g_iSqNpcUserId[slot] == userId)
		{
			return slot;
		}
	}
	return -1;
}

/** At most `share` percent of slot `slot`'s max health, never under SQ_NPC_HURT_FLOOR. */
static float SideQuestNpc_Share(int slot, float share)
{
	float most = float(g_iSqNpcMost[slot]) * share / 100.0;
	return most < SQ_NPC_HURT_FLOOR ? SQ_NPC_HURT_FLOOR : most;
}

/**
 * Caps the damage a quest NPC takes in one hit (titan_sidequests_npc_hit_cap)
 * and in one second (titan_sidequests_npc_damage_cap). Players and robots are
 * never hooked, so only the NPCs are capped.
 */
public Action SideQuestNpc_OnTakeDamage(int victim, int &attacker, int &inflictor, float &damage, int &damagetype)
{
	int slot = SideQuestNpc_SlotOf(victim);
	if (slot == -1 || damage <= 0.0)
	{
		return Plugin_Continue;
	}
	Action result = Plugin_Continue;
	float hitShare = g_cvSqNpcHitShare.FloatValue;
	if (hitShare > 0.0)
	{
		float hitMost = SideQuestNpc_Share(slot, hitShare);
		if (damage > hitMost)
		{
			damage = hitMost;
			result = Plugin_Changed;
		}
	}
	float share = g_cvSqNpcHurtShare.FloatValue;
	if (share <= 0.0)
	{
		return result;
	}
	float now = GetGameTime();
	if (now - g_flSqNpcWindowAt[slot] >= 1.0)
	{
		g_flSqNpcWindowAt[slot] = now;
		g_flSqNpcWindowHurt[slot] = 0.0;
	}
	float room = SideQuestNpc_Share(slot, share) - g_flSqNpcWindowHurt[slot];
	if (room < 0.0)
	{
		room = 0.0;
	}
	if (damage <= room)
	{
		g_flSqNpcWindowHurt[slot] += damage;
		return result;
	}
	damage = room;
	g_flSqNpcWindowHurt[slot] += room;
	return Plugin_Changed;
}

/** Where the running quest's objective stands now (the Civilian, an Engineer, the zone or the marked robot). */
bool SideQuestNpc_ObjectiveSpot(float spot[3])
{
	switch (g_iSqKind)
	{
		case SQ_KIND_ESCORT, SQ_KIND_PROTECT, SQ_KIND_MEDIC:
		{
			// The first standing NPC, below (the Medic only once revived).
		}
		case SQ_KIND_DEFEND, SQ_KIND_CAPTURE, SQ_KIND_EXTRACT, SQ_KIND_LINE, SQ_KIND_DEFUSE, SQ_KIND_TANK, SQ_KIND_SUPPLY, SQ_KIND_HOTZONE, SQ_KIND_CRATE, SQ_KIND_FORT:
		{
			spot[0] = g_flSqZone[0];
			spot[1] = g_flSqZone[1];
			spot[2] = g_flSqZone[2];
			return true;
		}
		case SQ_KIND_GIANT, SQ_KIND_BUSTER:
		{
			return SideQuestMvM_TargetSpot(spot);
		}
		default:
		{
			return false;
		}
	}
	for (int slot = 0; slot < g_iSqNpcCount; slot++)
	{
		if (SideQuestNpc_Standing(slot))
		{
			GetClientAbsOrigin(SideQuestNpc_Get(slot), spot);
			return true;
		}
	}
	return false;
}

/** Back to the slot's raised max health, full (after a revive resets it). */
void SideQuestNpc_Refill(int slot)
{
	int bot = SideQuestNpc_Get(slot);
	if (bot > 0 && IsClientInGame(bot) && IsPlayerAlive(bot))
	{
		SideQuestNpc_SetHealth(bot, g_iSqNpcMost[slot]);
	}
}

/** Standing NPCs; `fallen` gets the first slot that is down or gone (-1 when none). */
int SideQuestNpc_CountStanding(int &fallen)
{
	fallen = -1;
	int standing = 0;
	for (int slot = 0; slot < g_iSqNpcCount; slot++)
	{
		if (SideQuestNpc_Standing(slot))
		{
			standing++;
		}
		else if (fallen == -1)
		{
			fallen = slot;
		}
	}
	return standing;
}

/** player_death of `victim`: one of ours stays down for the quest even when the server respawns it at once. */
void SideQuestNpc_OnDeath(int victim, int deathFlags)
{
	if (victim <= 0 || (deathFlags & TF_DEATHFLAG_DEADRINGER))
	{
		return;
	}
	int slot = SideQuestNpc_SlotOf(victim);
	if (slot != -1)
	{
		g_bSqNpcDown[slot] = true;
	}
}

/** Health of a slot, 0 when it is down. */
int SideQuestNpc_Health(int slot)
{
	if (!SideQuestNpc_Standing(slot))
	{
		return 0;
	}
	return GetClientHealth(SideQuestNpc_Get(slot));
}

/** Max health of a slot. */
int SideQuestNpc_Most(int slot)
{
	return g_iSqNpcMost[slot];
}

/** Living humans of the slot's team near it become contributors; returns how many are near. */
int SideQuestNpc_MarkNear(int slot, float radius)
{
	int bot = SideQuestNpc_Get(slot);
	if (bot <= 0 || !IsClientInGame(bot) || !IsPlayerAlive(bot))
	{
		return 0;
	}
	float at[3];
	GetClientAbsOrigin(bot, at);
	int near = 0;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!SideQuest_IsLiving(client, g_iSqNpcTeam[slot]))
		{
			continue;
		}
		float pos[3];
		GetClientAbsOrigin(client, pos);
		if (GetVectorDistance(pos, at) <= radius)
		{
			near++;
			g_bSqContributor[client] = true;
		}
	}
	return near;
}

void SideQuestNpc_RemoveAll()
{
	for (int slot = 0; slot < SQ_MAX_NPCS; slot++)
	{
		int bot = SideQuestNpc_Get(slot);
		g_iSqNpcUserId[slot] = 0;
		if (bot > 0 && IsClientInGame(bot) && IsFakeClient(bot))
		{
			KickClient(bot, "Team contract over");
		}
	}
	g_iSqNpcCount = 0;
}

/** Plugin unload: kick every fake client this plugin made, also ones a reload forgot. */
void SideQuestNpc_OnPluginEnd()
{
	SideQuestNpc_RemoveAll();
	for (int client = 1; client <= MaxClients; client++)
	{
		if (g_bSqBot[client] && IsClientInGame(client) && IsFakeClient(client))
		{
			KickClient(client, "Team contract over");
		}
	}
}
