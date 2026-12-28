// titan-legends: each legend's signature skill (#867), on top of its power
// (powers.sp). The skill follows the roster's power key, one per legend (the
// roster is data; nothing here names a player):
// - kritzkrieg (medic): Nuclear Option. titan-consumables' own nuke
//   (TitanConsumables_LaunchNuke) at the spots where most targets stand.
// - brawl (heavy): Wall of Text. A shockwave: damage, knockback and a slow.
// - mimic (pyro): Purple Inferno. Rings of fire that ignite and push back.
// - arrowVolley (sniper): Hunter's Mark. Marked targets still in range take a
//   shot through walls.
// - revengeCrits (engineer): Thread Lock. Everyone near him is stunned.
// - cloak (spy): Backstab Tour. Vanishes, then stabs from behind.
// - larper (soldier; old key barrage): Banner Barrage. Plants his banner and
//   calls rockets onto the spots where targets stand (not one of The Larper's
//   modes, #973).
// Every skill is told first (chat, center text, a stock voice line or sound,
// a stock particle), lands after a wind-up, runs on a cooldown with a cap per
// fight (one spawn) and scales with the humans on the server. Targets: every
// player not on the legend's side; where the legend is neutral (not a robot
// server, #862) both teams. Damage is a share of the victim's max health (on
// x1000 of the health they have when that is more, #1163). TF2
// drops a hit between teammates, so a teammate of the legend's bot is hit by
// the world and the kill feed still credits the legend
// (Signature_OnPlayerDeathPre). The skills themselves: signature-skills.sp.

// titan-consumables (optional): its nuke, launched for another plugin.
native bool TitanConsumables_LaunchNuke(int client, const float pos[3], bool everyone);

/** The first cast comes this many power ticks (seconds) after the legend joins. */
#define SIG_FIRST_TICK   20
#define SIG_NUKE_RADIUS  1200.0
#define SIG_NUKE_MAX     3
/** Rings of fire and stabs per cast, at most. */
#define SIG_STEPS_MAX    3
#define SIG_MARK_RANGE   2500.0
#define SIG_FIRE_RADIUS  650.0
#define SIG_TARGETS_MAX  4
#define SIG_BARRAGE_RANGE 1500.0
#define SIG_SOUND_ALARM  "vo/announcer_security_warning.mp3"
#define SIG_SOUND_BEEP   "misc/rd_finale_beep01.wav"
#define SIG_SOUND_BELL   "misc/halloween/strongman_bell_01.wav"
#define SIG_SOUND_FIRE   "weapons/gas_can_explode.wav"
#define SIG_SOUND_BLAST  "weapons/explode3.wav"
#define SIG_SOUND_SHOT   "weapons/sniper_shoot_crit.wav"
#define SIG_SOUND_STAB   "vo/spy_specialcompleted01.mp3"
#define SIG_BEAM         "materials/sprites/laserbeam.vmt"

enum
{
	Sig_None = 0,
	Sig_Nuke,
	Sig_Shockwave,
	Sig_Inferno,
	Sig_Mark,
	Sig_Lock,
	Sig_Stab,
	Sig_Barrage
};

static const char s_sSigKeys[][] = { "", "kritzkrieg", "brawl", "mimic", "arrowVolley", "revengeCrits", "cloak", "larper" };
static const char s_sSigNames[][] =
{
	"", "Nuclear Option", "Wall of Text", "Purple Inferno", "Hunter's Mark", "Thread Lock", "Backstab Tour",
	"Banner Barrage"
};
static const char s_sSigWarnings[][] =
{
	"",
	"is calling in a NUKE! Get away from the marked spot!",
	"is winding up a shout! Get back!",
	"takes a deep breath! Get away from the fire!",
	"is marking targets! Get out of his range!",
	"is locking the thread! Get away from him!",
	"has vanished! Watch your back!",
	"plants his banner and calls in rockets! Get off the marked spots!"
};
static const char s_sSigSounds[][] =
{
	"", SIG_SOUND_ALARM, "vo/heavy_battlecry01.mp3", "vo/pyro_battlecry01.mp3", "vo/sniper_battlecry01.mp3",
	"vo/engineer_battlecry01.mp3", "misc/halloween/spell_stealth.wav", "vo/soldier_battlecry01.mp3"
};
static const int s_iSigCooldowns[] = { 0, 50, 25, 25, 30, 30, 30, 30 };
static const int s_iSigCaps[] = { 0, 3, 6, 6, 5, 5, 5, 5 };
float g_fSigWindups[] = { 0.0, 3.0, 2.0, 2.0, 3.0, 2.5, 2.0, 2.5 };

/* Per legend slot (#1080): each legend casts its own skill on its own clock. */
static ConVar s_cvSignatures;
static int s_iSig[MAX_LEGENDS_ACTIVE];
static int s_iSigCasts[MAX_LEGENDS_ACTIVE];
static int s_iSigNextTick[MAX_LEGENDS_ACTIVE];
/**
 * New at every start and stop of the slot: a wind-up timer carries it, so the
 * cast of an earlier legend (or of another slot) does nothing. The slot is
 * token % MAX_LEGENDS_ACTIVE.
 */
static int s_iSigToken[MAX_LEGENDS_ACTIVE];
static int s_iSigTokenNext;
/** Steps left of a skill in steps (rings, stabs), one a second. */
static int s_iSigSteps[MAX_LEGENDS_ACTIVE];
/** Userids of this cast's targets (marked, stabbed). */
int g_iSigTargets[MAX_LEGENDS_ACTIVE][SIG_TARGETS_MAX];
int g_iSigTargetCount[MAX_LEGENDS_ACTIVE];
int g_iSigBeam;
/** GetGameTime() of a skill's last hit on each player, and the userid of the legend that cast it (kill feed credit). */
static float s_fSigHitAt[MAXPLAYERS + 1];
static int s_iSigHitBy[MAXPLAYERS + 1];
/** Players hit and damage dealt by the slot's skill since its last log line (#1163). */
static int s_iSigHits[MAX_LEGENDS_ACTIVE];
static float s_fSigDamage[MAX_LEGENDS_ACTIVE];

void Signature_MarkOptional()
{
	MarkNativeAsOptional("TitanConsumables_LaunchNuke");
}

void Signature_Init()
{
	s_cvSignatures = CreateConVar("titan_legends_signatures", "1",
		"Legends use their signature skill (#867): 1 on, 0 off", _, true, 0.0, true, 1.0);
	HookEvent("player_death", Signature_OnPlayerDeathPre, EventHookMode_Pre);
}

void Signature_Precache()
{
	for (int i = 1; i < sizeof(s_sSigSounds); i++)
	{
		PrecacheSound(s_sSigSounds[i]);
	}
	PrecacheSound(SIG_SOUND_BEEP);
	PrecacheSound(SIG_SOUND_BELL);
	PrecacheSound(SIG_SOUND_FIRE);
	PrecacheSound(SIG_SOUND_BLAST);
	PrecacheSound(SIG_SOUND_SHOT);
	PrecacheSound(SIG_SOUND_STAB);
	g_iSigBeam = PrecacheModel(SIG_BEAM);
	Titan_PrecacheParticle("ping_circle");
	Titan_PrecacheParticle("heavy_ring_of_fire");
	Titan_PrecacheParticle("teleported_mvm_bot");
	for (int i = 0; i <= MaxClients; i++)
	{
		s_fSigHitAt[i] = -1000.0;
		s_iSigHitBy[i] = 0;
	}
}

/** A new token of `slot`: every earlier wind-up of the slot does nothing. */
static void Sig_NewToken(int slot)
{
	s_iSigTokenNext = (s_iSigTokenNext + 1) & 0x00FFFFFF;
	s_iSigToken[slot] = s_iSigTokenNext * MAX_LEGENDS_ACTIVE + slot;
}

/** The slot's legend of a wind-up timer `token`, 0 when it left or the token is old. */
static int Sig_TokenLegend(int token)
{
	int slot = token % MAX_LEGENDS_ACTIVE;
	if (slot < 0 || token != s_iSigToken[slot])
	{
		return 0;
	}
	int client = g_iBoss[slot];
	return client != 0 && IsClientInGame(client) && IsPlayerAlive(client) ? client : 0;
}

/** The skill of the legend of `slot` from its power key (g_Boss[slot].power, never the power mimic borrowed). */
void Signature_Start(int slot)
{
	Sig_NewToken(slot);
	s_iSig[slot] = Sig_None;
	for (int i = 1; i < sizeof(s_sSigKeys); i++)
	{
		if (StrEqual(g_Boss[slot].power, s_sSigKeys[i]))
		{
			s_iSig[slot] = i;
			break;
		}
	}
	if (s_iSig[slot] == Sig_None && Legends_PowerFromKey(g_Boss[slot].power) == LegendPower_Larper)
	{
		s_iSig[slot] = Sig_Barrage; // the old key `barrage`
	}
	s_iSigCasts[slot] = 0;
	Sig_ResetNukes(slot);
	s_iSigNextTick[slot] = SIG_FIRST_TICK;
	s_iSigSteps[slot] = 0;
	g_iSigTargetCount[slot] = 0;
}

void Signature_Stop(int slot)
{
	Sig_NewToken(slot);
	s_iSig[slot] = Sig_None;
	s_iSigSteps[slot] = 0;
	g_iSigTargetCount[slot] = 0;
}

/** Each power tick (1 s): cast when the cooldown is over, the cap not reached and someone is there to hit. */
void Signature_Tick(int client)
{
	int slot = Legends_SlotOf(client);
	if (slot == -1)
	{
		return;
	}
	int sig = s_iSig[slot];
	if (sig == Sig_None || !s_cvSignatures.BoolValue || s_iSigCasts[slot] >= s_iSigCaps[sig]
		|| g_iBossTicks[slot] < s_iSigNextTick[slot])
	{
		return;
	}
	if (sig == Sig_Nuke && GetFeatureStatus(FeatureType_Native, "TitanConsumables_LaunchNuke") != FeatureStatus_Available)
	{
		return;
	}
	g_iSigTargetCount[slot] = 0;
	if (Sig_Nearest(client, Sig_CastRange(sig)) == 0)
	{
		return;
	}
	s_iSigCasts[slot]++;
	s_iSigNextTick[slot] = g_iBossTicks[slot] + s_iSigCooldowns[sig];
	Sig_Announce(client, slot);
	if (sig == Sig_Mark)
	{
		Sig_MarkTargets(client);
	}
	else if (sig == Sig_Barrage)
	{
		Sig_MarkBarrage(client);
	}
	else if (sig == Sig_Stab)
	{
		TF2_AddCondition(client, TFCond_Stealthed, g_fSigWindups[Sig_Stab] + float(SIG_STEPS_MAX) + 1.0);
	}
	CreateTimer(g_fSigWindups[sig], Timer_SigFire, s_iSigToken[slot], TIMER_FLAG_NO_MAPCHANGE);
}

static void Sig_Announce(int client, int slot)
{
	int sig = s_iSig[slot];
	char title[128], color[8];
	Legends_Title(g_Boss[slot], title, sizeof(title));
	Legends_TeamColor(g_Boss[slot], color, sizeof(color));
	PrintToChatAll("\x07%s%s\x01 uses \x07%s%s\x01: %s", color, title, color, s_sSigNames[sig], s_sSigWarnings[sig]);
	PrintCenterTextAll("%s %s", title, s_sSigWarnings[sig]);
	EmitSoundToAll(s_sSigSounds[sig]);
	float pos[3];
	GetClientAbsOrigin(client, pos);
	Titan_CreateParticleAt("ping_circle", pos, g_fSigWindups[sig]);
}

public Action Timer_SigFire(Handle timer, int token)
{
	int client = Sig_TokenLegend(token);
	if (client == 0)
	{
		return Plugin_Stop;
	}
	int slot = token % MAX_LEGENDS_ACTIVE;
	s_iSigHits[slot] = 0;
	s_fSigDamage[slot] = 0.0;
	switch (s_iSig[slot])
	{
		case Sig_Nuke: Sig_FireNukes(client);
		case Sig_Shockwave: Sig_DoShockwave(client);
		case Sig_Mark: Sig_DoMarkShots(client);
		case Sig_Lock: Sig_DoLock(client);
		case Sig_Barrage: Sig_DoBarrage(client);
		case Sig_Inferno, Sig_Stab:
		{
			s_iSigSteps[slot] = Sig_Scaled(1, 8, SIG_STEPS_MAX);
			g_iSigTargetCount[slot] = 0;
			Sig_Step(client, slot);
			if (s_iSigSteps[slot] > 0)
			{
				CreateTimer(1.0, Timer_SigStep, token, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
			}
		}
	}
	if (s_iSigSteps[slot] <= 0)
	{
		Sig_LogCast(client, slot);
	}
	return Plugin_Stop;
}

/** One game log line per cast: who it hit and for how much (the nuke's hits are titan-consumables'). */
static void Sig_LogCast(int client, int slot)
{
	if (s_iSig[slot] != Sig_Nuke)
	{
		LogMessage("Legends: %N cast %s: %d hits, %.0f damage", client, s_sSigNames[s_iSig[slot]], s_iSigHits[slot], s_fSigDamage[slot]);
	}
}

public Action Timer_SigStep(Handle timer, int token)
{
	int client = Sig_TokenLegend(token);
	int slot = token % MAX_LEGENDS_ACTIVE;
	if (client == 0 || s_iSigSteps[slot] <= 0)
	{
		return Plugin_Stop;
	}
	Sig_Step(client, slot);
	if (s_iSigSteps[slot] > 0)
	{
		return Plugin_Continue;
	}
	Sig_LogCast(client, slot);
	return Plugin_Stop;
}

static void Sig_Step(int client, int slot)
{
	s_iSigSteps[slot]--;
	if (s_iSig[slot] == Sig_Inferno)
	{
		Sig_DoFireRing(client);
		return;
	}
	Sig_DoStab(client);
	if (s_iSigSteps[slot] <= 0)
	{
		TF2_RemoveCondition(client, TFCond_Stealthed);
	}
}

/* -------------------------------- targets --------------------------------- */

/** `base` plus one per `perHumans` humans on the server, at most `most`. */
int Sig_Scaled(int base, int perHumans, int most)
{
	int value = base + Legends_CountHumans() / perHumans;
	return value < most ? value : most;
}

/** Radius of the shockwave and the lock: 500 plus 15 per human, at most 800. */
float Sig_Radius()
{
	float radius = 500.0 + 15.0 * float(Legends_CountHumans());
	return radius < 800.0 ? radius : 800.0;
}

/** A skill is cast only with a target within its reach (0: anywhere on the map). */
static float Sig_CastRange(int sig)
{
	switch (sig)
	{
		case Sig_Shockwave, Sig_Lock: return Sig_Radius();
		case Sig_Inferno: return SIG_FIRE_RADIUS;
		case Sig_Mark: return SIG_MARK_RANGE;
		case Sig_Barrage: return SIG_BARRAGE_RANGE;
	}
	return 0.0;
}

/**
 * A living player not on the legend's side; on a server where the legend is
 * neutral, either team. Never another legend (#1080): a skill's share of max
 * health would take a legend's robot health in one cast.
 */
bool Sig_IsTarget(int client, int victim)
{
	if (victim == client || !IsClientInGame(victim) || !IsPlayerAlive(victim) || Legends_IsLegend(victim))
	{
		return false;
	}
	int team = GetClientTeam(victim);
	return team > 1 && (!g_bRobotServer || team != GetClientTeam(client));
}

bool Sig_InRange(int client, int victim, float range)
{
	if (!Sig_IsTarget(client, victim))
	{
		return false;
	}
	float pos[3], target[3];
	GetClientAbsOrigin(client, pos);
	GetClientAbsOrigin(victim, target);
	return GetVectorDistance(pos, target) <= range;
}

/** `victim` is a target of this cast of the legend of `slot`. */
bool Sig_Picked(int slot, int victim)
{
	int userid = GetClientUserId(victim);
	for (int i = 0; i < g_iSigTargetCount[slot]; i++)
	{
		if (g_iSigTargets[slot][i] == userid)
		{
			return true;
		}
	}
	return false;
}

void Sig_Pick(int slot, int victim)
{
	if (g_iSigTargetCount[slot] < SIG_TARGETS_MAX)
	{
		g_iSigTargets[slot][g_iSigTargetCount[slot]] = GetClientUserId(victim);
		g_iSigTargetCount[slot]++;
	}
}

/** The nearest target not picked in this cast of the legend `client`, within `range` (any range for 0); 0 when none. */
int Sig_Nearest(int client, float range)
{
	int slot = Legends_SlotOf(client);
	if (slot == -1)
	{
		return 0;
	}
	float pos[3], target[3];
	GetClientAbsOrigin(client, pos);
	int best = 0;
	float bestDistance = 0.0;
	for (int victim = 1; victim <= MaxClients; victim++)
	{
		if (!Sig_IsTarget(client, victim) || Sig_Picked(slot, victim))
		{
			continue;
		}
		GetClientAbsOrigin(victim, target);
		float distance = GetVectorDistance(pos, target);
		if ((range <= 0.0 || distance <= range) && (best == 0 || distance < bestDistance))
		{
			best = victim;
			bestDistance = distance;
		}
	}
	return best;
}

/** `share` of the victim's health (Sig_HealthBase), dealt by the legend (by the world to the bot's teammates). */
void Sig_Hurt(int client, int victim, float share, int type)
{
	float damage = float(Sig_HealthBase(victim)) * share;
	int slot = Legends_SlotOf(client);
	if (slot != -1)
	{
		s_iSigHits[slot]++;
		s_fSigDamage[slot] += damage;
	}
	s_fSigHitAt[victim] = GetGameTime();
	s_iSigHitBy[victim] = GetClientUserId(client);
	int by = GetClientTeam(victim) == GetClientTeam(client) ? 0 : client;
	SDKHooks_TakeDamage(victim, by, by, damage > 1.0 ? damage : 1.0, type | DMG_PREVENT_PHYSICS_FORCE);
}

/** Throw the victim away from the legend. */
void Sig_Push(int client, int victim, float speed, float lift)
{
	float from[3], to[3], velocity[3];
	GetClientAbsOrigin(client, from);
	GetClientAbsOrigin(victim, to);
	SubtractVectors(to, from, velocity);
	velocity[2] = 0.0;
	NormalizeVector(velocity, velocity);
	ScaleVector(velocity, speed);
	velocity[2] = lift;
	TeleportEntity(victim, NULL_VECTOR, NULL_VECTOR, velocity);
}

/** A kill by a skill's world hit (a teammate of a neutral legend's bot) is the casting legend's in the kill feed. */
public Action Signature_OnPlayerDeathPre(Event event, const char[] name, bool dontBroadcast)
{
	if (event.GetInt("attacker") != 0)
	{
		return Plugin_Continue;
	}
	int victim = GetClientOfUserId(event.GetInt("userid"));
	if (victim == 0 || Legends_IsLegend(victim) || GetGameTime() - s_fSigHitAt[victim] > 0.25)
	{
		return Plugin_Continue;
	}
	int by = s_iSigHitBy[victim];
	if (Legends_SlotOfUserId(by) == -1)
	{
		return Plugin_Continue; // that legend left already
	}
	event.SetInt("attacker", by);
	return Plugin_Changed;
}
