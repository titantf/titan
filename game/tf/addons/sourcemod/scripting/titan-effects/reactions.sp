// titan-effects: taunt and ubercharge reactions (legacy
// titan/item/type/{taunt,ubercharge}.sp). The taunt hook runs for every
// emitted sound, so it only touches cached strings.

#define TAUNT_DIR_FORMAT "Titan2.1/Content/Items/8/%s.mp3"
#define UBER_DIR_FORMAT "Titan2.1/Content/Items/9/%s.mp3"
#define TAUNT_DEFAULT_GUITAR "player/brutal_legend_taunt.wav"
#define TAUNT_BLAST_SOUND "weapons/explode3.wav"
#define TAUNT_BLAST_EFFECT "ExplosionCore_MidAir"
/** Seconds between two blasts of a player: a taunt can be started again at once. */
#define TAUNT_BLAST_GAP 3.0

/** Game time of each player's last blast. */
static float s_fTauntBlast[MAXPLAYERS + 1];

void Reactions_Init()
{
	AddNormalSoundHook(Hook_TauntReaction);
	HookEvent("player_chargedeployed", Event_UberchargeReaction);
}

void Reactions_OnMapStart()
{
	PrecacheSound(TAUNT_BLAST_SOUND, true);
	Titan_PrecacheParticle(TAUNT_BLAST_EFFECT);
	for (int client = 0; client < sizeof(s_fTauntBlast); client++)
	{
		s_fTauntBlast[client] = -TAUNT_BLAST_GAP;
	}
}

/**
 * Taunt Music "Explosion" (#2277): a blast on the player when a taunt starts.
 * Only a picture and a sound, it hurts nobody. A hidden player shows none.
 */
void Reactions_OnTaunt(int client)
{
	if (!Effects_IsHuman(client) || !IsPlayerAlive(client) || !Voice_IsTauntBlast("taunt", g_sTaunt[client])
		|| Titan_IsHidden(client) || Effects_IsGhost(client))
	{
		return;
	}
	float now = GetGameTime();
	if (now - s_fTauntBlast[client] < TAUNT_BLAST_GAP)
	{
		return;
	}
	s_fTauntBlast[client] = now;
	float pos[3];
	GetClientAbsOrigin(client, pos);
	pos[2] += 40.0;
	Titan_CreateParticleAt(TAUNT_BLAST_EFFECT, pos, 3.0);
	for (int i = 1; i <= MaxClients; i++)
	{
		if (Effects_IsHuman(i) && !g_Settings[i].mute)
		{
			EmitSoundToClient(i, TAUNT_BLAST_SOUND, client, SNDCHAN_BODY, _, _, g_Settings[i].volume, 100);
		}
	}
}

/** Replaces the conga/disco and guitar taunt music with the equipped taunt reaction. */
public Action Hook_TauntReaction(int clients[MAXPLAYERS], int &numClients, char sample[PLATFORM_MAX_PATH],
	int &entity, int &channel, float &volume, int &level, int &pitch, int &flags,
	char soundEntry[PLATFORM_MAX_PATH], int &seed)
{
	if (entity < 1 || entity > MaxClients || g_sTaunt[entity][0] == '\0' || !IsClientInGame(entity))
	{
		return Plugin_Continue;
	}
	char sound[PLATFORM_MAX_PATH];
	if (StrContains(sample, "disco", false) != -1)
	{
		if (Voice_IsDiscoTaunt(g_sTaunt[entity]))
		{
			Format(sound, sizeof(sound), TAUNT_DIR_FORMAT, g_sTaunt[entity]);
			Sound_Body(sound, entity, sample); // the taunt's own music for who does not hear ours
			return Plugin_Handled;
		}
		return Plugin_Continue;
	}
	if (StrContains(sample, "brutal_legend_taunt", false) != -1 && Voice_IsSafeName(g_sTaunt[entity])
		&& !Voice_IsTauntBlast("taunt", g_sTaunt[entity]))
	{
		Format(sound, sizeof(sound), TAUNT_DIR_FORMAT, g_sTaunt[entity]);
		Sound_Body(sound, entity, TAUNT_DEFAULT_GUITAR);
		return Plugin_Handled;
	}
	return Plugin_Continue;
}

public void Event_UberchargeReaction(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (!Effects_IsHuman(client) || !IsPlayerAlive(client) || !Voice_IsSafeName(g_sUbercharge[client]))
	{
		return;
	}
	if (!Titan_IsValidEnt(GetPlayerWeaponSlot(client, TFWeaponSlot_Secondary)))
	{
		return;
	}
	char sound[PLATFORM_MAX_PATH];
	Format(sound, sizeof(sound), UBER_DIR_FORMAT, g_sUbercharge[client]);
	Sound_Body(sound, client);
	int patient = Titan_GetHealingTarget(client);
	if (patient > 0)
	{
		Sound_Body(sound, patient);
	}
}
