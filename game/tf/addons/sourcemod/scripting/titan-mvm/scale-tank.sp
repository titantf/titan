// titan-mvm: no tank on a Machine Attacks map has more health than the team can take off before it
// reaches the hatch (titantf/titan#1698). Episode 8's wave 9 tank has 100,000,000 health in its
// mission, 240,000,000 with the scaling of scale.sp: nobody could beat it, and nothing else on the
// map stops it. Episode 15 has the only other tanks of these maps.
//
// The limit is the lower of
//   - SCALE_TANK_EACH per defender (15,000,000 for 8);
//   - what this team can do: its best damage per second on the tanks of the waves before, times the
//     seconds the tank needs for its path, times SCALE_TANK_SHARE (nobody shoots it all the way),
//     less the health of the other tanks on their way. Only once a tank was shot this mission.
// It only takes health off: a tank under it stays as scale.sp made it.
//
// With TF2x1000 tanks belong to scale-x1000.sp; Machine Attacks maps turn TF2x1000 off.
// The pure part is in scale-pure.sp. Included after scale-x1000.sp by titan-mvm.sp.

/** Tanks followed at once. */
#define SCALE_LIMIT_TANKS 16
/** Most path_track nodes followed. */
#define SCALE_LIMIT_NODES 256

static int s_iRef[SCALE_LIMIT_TANKS] = { INVALID_ENT_REFERENCE, ... };
static int s_iLeft[SCALE_LIMIT_TANKS];     // health at the last look
static float s_fSpawn[SCALE_LIMIT_TANKS];  // game time
static float s_fDamage;                    // taken off tanks this wave
static int s_iSeconds;                     // seconds of this wave in which a tank lost health
static bool s_bHit;                        // a tank lost health since the last timer tick
static float s_fBest;                      // best damage per second and defender on tanks this mission

void ScaleTank_Init()
{
	HookEvent("mvm_wave_complete", Event_ScaleTankWaveEnd, EventHookMode_PostNoCopy);
	HookEvent("mvm_wave_failed", Event_ScaleTankWaveEnd, EventHookMode_PostNoCopy);
	HookEventEx("mvm_reset_stats", Event_ScaleTankReset, EventHookMode_PostNoCopy);
	CreateTimer(1.0, Timer_ScaleTank, _, TIMER_REPEAT);
}

void ScaleTank_Reset()
{
	for (int slot = 0; slot < SCALE_LIMIT_TANKS; slot++)
	{
		s_iRef[slot] = INVALID_ENT_REFERENCE;
	}
	s_fDamage = 0.0;
	s_iSeconds = 0;
	s_bHit = false;
	s_fBest = 0.0;
}

/** The mission restarted or changed: the upgrades are gone, so is what the team did with them. A jump keeps both. */
public void Event_ScaleTankReset(Event event, const char[] name, bool dontBroadcast)
{
	if (CashCarry_Jumping())
	{
		return;
	}
	s_fDamage = 0.0;
	s_iSeconds = 0;
	s_fBest = 0.0;
}

public void Event_ScaleTankWaveEnd(Event event, const char[] name, bool dontBroadcast)
{
	if (s_fDamage > 0.0 && g_iScaleDefenders > 0)
	{
		float rate = Scale_TankRate(s_fDamage, s_iSeconds) / float(g_iScaleDefenders);
		if (rate > s_fBest)
		{
			s_fBest = rate;
		}
		LogMessage("MvM tank limit: %.0f damage on tanks in %d s this wave, %.0f per second and defender, best %.0f", s_fDamage, s_iSeconds, rate, s_fBest);
	}
	s_fDamage = 0.0;
	s_iSeconds = 0;
}

/** A tank spawned (Hook_TankSpawn): TF2 sets its health and speed first. */
void ScaleTank_OnTank(int tank)
{
	if (!g_bScaleX1000 && Scale_Active() && Mvm_MapContains("mvm_ma_"))
	{
		RequestFrame(Frame_ScaleTankLimit, EntIndexToEntRef(tank));
	}
}

public void Frame_ScaleTankLimit(int ref)
{
	int tank = EntRefToEntIndex(ref);
	if (tank <= MaxClients || !IsValidEntity(tank) || g_iScaleDefenders <= 0)
	{
		return;
	}
	int made = GetEntProp(tank, Prop_Data, "m_iMaxHealth");
	if (made <= 0)
	{
		return;
	}
	// The fixed limit first: it holds even if the way or the other tanks cannot be read.
	ScaleTank_Cap(tank, Scale_TankLimit(g_iScaleDefenders, 0.0, 0.0, 0.0));
	float others = 0.0;
	int free = -1;
	for (int slot = 0; slot < SCALE_LIMIT_TANKS; slot++)
	{
		int other = EntRefToEntIndex(s_iRef[slot]);
		if (other > MaxClients && IsValidEntity(other))
		{
			others += float(GetEntProp(other, Prop_Data, "m_iHealth"));
		}
		else
		{
			s_iRef[slot] = INVALID_ENT_REFERENCE;
			free = slot;
		}
	}
	float seconds = ScaleTank_Seconds(tank);
	int limit = Scale_TankLimit(g_iScaleDefenders, s_fBest * float(g_iScaleDefenders), seconds, others);
	ScaleTank_Cap(tank, limit);
	if (free != -1)
	{
		s_iRef[free] = ref;
		s_iLeft[free] = GetEntProp(tank, Prop_Data, "m_iHealth");
		s_fSpawn[free] = GetGameTime();
	}
	LogMessage("MvM tank limit: tank %d has %d health (%d before the limit of %d), %d defenders, %.0f s to the hatch, team's best %.0f damage per second", tank, GetEntProp(tank, Prop_Data, "m_iMaxHealth"), made, limit, g_iScaleDefenders, seconds, s_fBest * float(g_iScaleDefenders));
}

/** At most `limit` health for the tank; the share it has left stays. */
static void ScaleTank_Cap(int tank, int limit)
{
	int max = GetEntProp(tank, Prop_Data, "m_iMaxHealth");
	if (max > limit)
	{
		int health = GetEntProp(tank, Prop_Data, "m_iHealth");
		SetEntProp(tank, Prop_Data, "m_iMaxHealth", limit);
		SetEntProp(tank, Prop_Data, "m_iHealth", Scale_KeepShare(health, max, limit));
	}
}

/** Seconds the tank needs from the path_track it stands on to the last one, 0.0 when that cannot be read. */
static float ScaleTank_Seconds(int tank)
{
	float speed = HasEntProp(tank, Prop_Data, "m_speed") ? GetEntPropFloat(tank, Prop_Data, "m_speed") : 0.0;
	if (speed <= 0.0)
	{
		return 0.0;
	}
	float at[3], next[3];
	GetEntPropVector(tank, Prop_Data, "m_vecAbsOrigin", at);
	int node = -1;
	int found = -1;
	float nearest = 0.0;
	while ((found = FindEntityByClassname(found, "path_track")) != -1)
	{
		GetEntPropVector(found, Prop_Data, "m_vecAbsOrigin", next);
		float distance = GetVectorDistance(at, next);
		if (node == -1 || distance < nearest)
		{
			node = found;
			nearest = distance;
		}
	}
	float length = 0.0;
	for (int count = 0; node != -1 && count < SCALE_LIMIT_NODES; count++)
	{
		GetEntPropVector(node, Prop_Data, "m_vecAbsOrigin", at);
		node = GetEntPropEnt(node, Prop_Data, "m_pnext");
		if (node != -1)
		{
			GetEntPropVector(node, Prop_Data, "m_vecAbsOrigin", next);
			length += GetVectorDistance(at, next);
		}
	}
	return length / speed;
}

/** Add what the tank in `slot` lost since the last look. */
static void ScaleTank_Look(int slot, int tank)
{
	int health = GetEntProp(tank, Prop_Data, "m_iHealth");
	if (health < 0)
	{
		health = 0;
	}
	if (health < s_iLeft[slot])
	{
		s_fDamage += float(s_iLeft[slot] - health);
		s_bHit = true;
	}
	s_iLeft[slot] = health;
}

/** tank-stuck.sp is about to bring the tank to `left` health: that is not the team's damage (#1853). */
void ScaleTank_Drained(int tank, int left)
{
	int ref = EntIndexToEntRef(tank);
	for (int slot = 0; slot < SCALE_LIMIT_TANKS; slot++)
	{
		if (s_iRef[slot] == ref)
		{
			ScaleTank_Look(slot, tank);
			s_iLeft[slot] = left;
			return;
		}
	}
}

public Action Timer_ScaleTank(Handle timer)
{
	for (int slot = 0; slot < SCALE_LIMIT_TANKS; slot++)
	{
		int tank = s_iRef[slot] == INVALID_ENT_REFERENCE ? -1 : EntRefToEntIndex(s_iRef[slot]);
		if (tank > MaxClients && IsValidEntity(tank))
		{
			ScaleTank_Look(slot, tank);
		}
	}
	if (s_bHit)
	{
		s_bHit = false;
		s_iSeconds++;
	}
	return Plugin_Continue;
}

/** OnEntityDestroyed: the last damage, and a log line of how it went. */
void ScaleTank_OnDestroyed(int entity)
{
	if (entity <= MaxClients || entity >= 2048)
	{
		return;
	}
	int ref = EntIndexToEntRef(entity);
	if (ref == INVALID_ENT_REFERENCE)
	{
		return;
	}
	for (int slot = 0; slot < SCALE_LIMIT_TANKS; slot++)
	{
		if (s_iRef[slot] == ref)
		{
			ScaleTank_Look(slot, entity);
			LogMessage("MvM tank limit: tank %d gone after %.0f s with %d of %d health left, %d defenders", entity, GetGameTime() - s_fSpawn[slot], s_iLeft[slot], GetEntProp(entity, Prop_Data, "m_iMaxHealth"), g_iScaleDefenders);
			s_iRef[slot] = INVALID_ENT_REFERENCE;
			return;
		}
	}
}
