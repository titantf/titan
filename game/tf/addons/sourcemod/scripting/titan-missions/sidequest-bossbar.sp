// titan-missions: the side quest's objective health on TF2's own boss bar
// (#1092, Renown's objective_hud.inc), for every player of both teams: the
// Civilian (escort), the lowest Engineer (protect), the spot (defend), the
// marked giant robot or Sentry Buster on MvM (giant #1086, buster #1088), or
// the revived Medic (medic, #1184). The capture point (#1277) fills it up
// instead, with no low warning.
// Server side only: the map's monster_resource (m_iBossHealthPercentageByte
// 0..255, 0 hides it), or one made when the map has none. TF2 has one bar:
// while a Tank, MONOCULUS, Horsemann or Merasmus is alive, or something else
// (a titan legend, #1082) shows a value, the side quest leaves it alone and
// keeps only its text line. The bar goes to 0 when the quest ends (won,
// failed, round end, map end). At 25% the quest team gets one warning,
// unless the bar is a target it has to destroy.

static int s_iSqBarResource = INVALID_ENT_REFERENCE;
static int s_iSqBarWritten; // the byte the side quest wrote last, 0 = none
static const char s_sSqValveBosses[][] = { "tank_boss", "eyeball_boss", "headless_hatman", "merasmus" };

void SideQuestBar_OnMapStart()
{
	s_iSqBarResource = INVALID_ENT_REFERENCE;
	s_iSqBarWritten = 0;
	g_bSqBarWarned = false;
	PrecacheSound(SQ_SOUND_LOW, true);
}

/** The objective's health now, with its name for the warning; false when the running kind has none. */
static bool SideQuestBar_Health(int &health, int &most, char[] name, int maxlen)
{
	if (SideQuestDuel_Active())
	{
		return SideQuestDuel_BarHealth(health, most, name, maxlen); // #1274: the race leader's progress
	}
	switch (g_iSqKind)
	{
		case SQ_KIND_ESCORT:
		{
			health = SideQuestNpc_Health(0);
			most = SideQuestNpc_Most(0);
			strcopy(name, maxlen, "The Civilian");
			return true;
		}
		case SQ_KIND_PROTECT:
		{
			health = 0;
			for (int slot = 0; slot < g_iSqNpcCount; slot++)
			{
				int left = SideQuestNpc_Health(slot);
				health = health == 0 || (left > 0 && left < health) ? left : health;
			}
			most = SideQuestNpc_Most(0);
			strcopy(name, maxlen, "An Engineer");
			return true;
		}
		case SQ_KIND_DEFEND:
		{
			health = RoundToCeil(g_flSqProgress);
			most = 100;
			strcopy(name, maxlen, "The spot");
			return true;
		}
		case SQ_KIND_GIANT, SQ_KIND_BUSTER:
		{
			health = SideQuestMvM_TargetHealth();
			most = SideQuestMvM_TargetMost();
			strcopy(name, maxlen, g_iSqKind == SQ_KIND_GIANT ? "The giant" : "The Sentry Buster");
			return health > 0;
		}
		case SQ_KIND_CAPTURE:
		{
			return SideQuestCapture_BarHealth(health, most, name, maxlen);
		}
		case SQ_KIND_DEFUSE:
		{
			return SideQuestDefuse_BarHealth(health, most, name, maxlen);
		}
		case SQ_KIND_TANK:
		{
			return SideQuestTank_BarHealth(health, most, name, maxlen);
		}
		case SQ_KIND_SNIPER:
		{
			return SideQuestSniper_BarHealth(health, most, name, maxlen);
		}
		case SQ_KIND_SUPPLY:
		{
			return SideQuestSupply_BarHealth(health, most, name, maxlen);
		}
		case SQ_KIND_LASTSTAND:
		{
			return SideQuestLastStand_BarHealth(health, most, name, maxlen);
		}
		case SQ_KIND_FORT:
		{
			return SideQuestFort_BarHealth(health, most, name, maxlen);
		}
		case SQ_KIND_MEDIC:
		{
			return SideQuestMedic_BarHealth(health, most, name, maxlen);
		}
	}
	return false;
}

/** A boss of TF2's own is alive: it drives the bar itself. */
static bool SideQuestBar_ValveBoss()
{
	for (int i = 0; i < sizeof(s_sSqValveBosses); i++)
	{
		if (FindEntityByClassname(-1, s_sSqValveBosses[i]) != -1)
		{
			return true;
		}
	}
	return false;
}

/** The monster_resource entity, made when the map has none and `create`; -1 when none. */
static int SideQuestBar_Resource(bool create)
{
	int entity = EntRefToEntIndex(s_iSqBarResource);
	if (entity > MaxClients && IsValidEntity(entity))
	{
		return entity;
	}
	entity = FindEntityByClassname(-1, "monster_resource");
	if (entity == -1 && create && Titan_CanSpawnEntity())
	{
		entity = CreateEntityByName("monster_resource");
		if (entity > MaxClients)
		{
			DispatchSpawn(entity);
		}
	}
	if (entity <= MaxClients || !IsValidEntity(entity))
	{
		s_iSqBarResource = INVALID_ENT_REFERENCE;
		return -1;
	}
	s_iSqBarResource = EntIndexToEntRef(entity);
	return entity;
}

static void SideQuestBar_Write(int resource, int value)
{
	SetEntProp(resource, Prop_Send, "m_iBossHealthPercentageByte", value);
	if (HasEntProp(resource, Prop_Send, "m_iBossState"))
	{
		SetEntProp(resource, Prop_Send, "m_iBossState", 0);
	}
	s_iSqBarWritten = value;
}

/** Once a quest, at 25%: a chat line and a sound for the quest team. */
static void SideQuestBar_Warn(int health, int most, const char[] name)
{
	if (g_bSqBarWarned || g_bSqRace || !SideQuest_BarLow(health, most))
	{
		return;
	}
	g_bSqBarWarned = true;
	char color[16];
	char label[8];
	SideQuest_TeamColor(g_iSqTeam, color, sizeof(color));
	SideQuest_TeamLabel(g_iSqTeam, label, sizeof(label));
	for (int client = 1; client <= MaxClients; client++)
	{
		if (QL_IsHuman(client) && GetClientTeam(client) == g_iSqTeam)
		{
			Titan_PrintPlain(client, "%s%s TEAM CONTRACT\x01: %s is down to %d%%. Hold on!", color, label, name, SideQuest_Percent(float(health), float(most)));
			EmitSoundToClient(client, SQ_SOUND_LOW);
		}
	}
	LogMessage("Team contract %s: objective low (%d/%d)", g_sSqKindIds[g_iSqKind], health, most);
}

/** The bar shows something the team keeps safe: not a target it destroys, nor the capture point, which rises from 0. */
static bool SideQuestBar_Guards(int kind)
{
	return kind != SQ_KIND_CAPTURE && kind != SQ_KIND_GIANT && kind != SQ_KIND_BUSTER && kind != SQ_KIND_TANK && kind != SQ_KIND_SNIPER;
}

/** Every tick: the bar follows the objective's health while the quest may drive it. */
void SideQuestBar_Tick()
{
	int health;
	int most;
	char name[24];
	if (!SideQuestBar_Health(health, most, name, sizeof(name)))
	{
		return;
	}
	if (SideQuestBar_Guards(g_iSqKind))
	{
		SideQuestBar_Warn(health, most, name);
	}
	int resource = SideQuestBar_Resource(!SideQuestBar_ValveBoss());
	if (resource == -1)
	{
		return;
	}
	int current = GetEntProp(resource, Prop_Send, "m_iBossHealthPercentageByte");
	if (!SideQuest_BarFree(current, s_iSqBarWritten, SideQuestBar_ValveBoss()))
	{
		s_iSqBarWritten = 0; // someone else's bar now: never clear it
		return;
	}
	SideQuestBar_Write(resource, SideQuest_BarByte(health, most));
}

/** The quest ended: the bar goes to 0 unless someone else drives it now. */
void SideQuestBar_Clear()
{
	g_bSqBarWarned = false;
	if (s_iSqBarWritten == 0)
	{
		return;
	}
	int resource = SideQuestBar_Resource(false);
	if (resource != -1 && GetEntProp(resource, Prop_Send, "m_iBossHealthPercentageByte") == s_iSqBarWritten)
	{
		SideQuestBar_Write(resource, 0);
	}
	s_iSqBarWritten = 0;
}
