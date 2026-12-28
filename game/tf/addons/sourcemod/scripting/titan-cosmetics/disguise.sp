// titan-cosmetics: what a disguised Spy copies of the player in the disguise
// (#1841): the respawn effect that player shows right now, and their skin
// (disguise_skin.sp, disguise_model.sp, skin_tail.sp). The hats and weapons are copied by TF2
// itself, and disguise_items.sp logs what came along. The enemies of the Spy see it; the
// Spy and their team see none, as before. When to copy comes from
// include/titan/disguise.inc.

#define DISGUISE_TICK 0.5

/** The particle the disguise copied, "" is none; kept until it ends, also when the target dies or leaves. */
static char s_sRespawnCopied[MAXPLAYERS + 1][RESPAWN_PARTICLE_MAX];
/** When a 7 s effect is over, also for a copy whose target died before; 0.0 is with the disguise. */
static float s_flRespawnEndsAt[MAXPLAYERS + 1];
static int s_iRespawnCopy[MAXPLAYERS + 1] = { INVALID_ENT_REFERENCE, ... };

void Disguise_Init()
{
	Titan_DisguiseInit(Disguise_Copy, Disguise_End);
	CreateTimer(DISGUISE_TICK, Timer_Disguise, _, TIMER_REPEAT);
}

/** TitanDisguiseCopy. */
public void Disguise_Copy(int spy, int target, bool first)
{
	char particle[RESPAWN_PARTICLE_MAX];
	if (EntRefToEntIndex(g_iRespawnEffect[target]) > MaxClients)
	{
		strcopy(particle, sizeof(particle), g_sRespawnShown[target]);
	}
	if (!StrEqual(particle, s_sRespawnCopied[spy]))
	{
		Disguise_HideRespawn(spy);
		strcopy(s_sRespawnCopied[spy], sizeof(s_sRespawnCopied[]), particle);
	}
	s_flRespawnEndsAt[spy] = particle[0] == '\0' ? 0.0 : g_flRespawnEndsAt[target];
	Disguise_Draw(spy);
	if (first && particle[0] != '\0')
	{
		LogMessage("Disguise: %N copies the respawn effect of %N for the enemy team: %s", spy, target, particle);
	}
	DisguiseSkin_Copy(spy, target, first);
	DisguiseModel_Copy(spy, target, first);
	SkinTail_Copy(spy, target, first);
	if (first)
	{
		DisguiseItems_Log(spy, target);
	}
}

/** TitanDisguiseEnd: nothing of the copied look stays. */
public void Disguise_End(int spy)
{
	Disguise_EndRespawn(spy);
	DisguiseSkin_End(spy);
	DisguiseModel_End(spy);
	SkinTail_CopyEnd(spy);
}

static void Disguise_EndRespawn(int spy)
{
	Disguise_HideRespawn(spy);
	s_sRespawnCopied[spy][0] = '\0';
	s_flRespawnEndsAt[spy] = 0.0;
}

/** Cloaked on top of the disguise: gone at once, and back from Timer_Disguise. */
void Disguise_Hide(int spy)
{
	Disguise_HideRespawn(spy);
	DisguiseSkin_Hide(spy);
	DisguiseModel_Hide(spy);
	SkinTail_CopyHide(spy);
}

static void Disguise_HideRespawn(int spy)
{
	int entity = EntRefToEntIndex(s_iRespawnCopy[spy]);
	if (entity > MaxClients && IsValidEntity(entity))
	{
		Titan_EndEffect(entity);
	}
	s_iRespawnCopy[spy] = INVALID_ENT_REFERENCE;
}

/** Changes of the targets, and an effect that is missing: after a cloak, or when the map took it. */
public Action Timer_Disguise(Handle timer)
{
	Titan_DisguiseTick();
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client))
		{
			SkinViewers_Read(client);
		}
	}
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!IsClientInGame(client))
		{
			continue;
		}
		if (Titan_DisguiseOn(client))
		{
			Disguise_Draw(client);
			DisguiseSkin_Draw(client);
			DisguiseModel_Draw(client);
			SkinTail_CopyDraw(client);
		}
		DisguiseModel_Check(client);
		SkinViewers_Check(client);
		SkinProp_Check(client);
	}
	return Plugin_Continue;
}

static void Disguise_Draw(int spy)
{
	if (s_flRespawnEndsAt[spy] > 0.0 && GetGameTime() >= s_flRespawnEndsAt[spy])
	{
		Disguise_EndRespawn(spy);
		return;
	}
	if (!Titan_ShowsDisguise(spy))
	{
		Disguise_HideRespawn(spy);
		return;
	}
	if (s_sRespawnCopied[spy][0] == '\0' || EntRefToEntIndex(s_iRespawnCopy[spy]) > MaxClients || !Titan_CanSpawnEntity())
	{
		return;
	}
	int entity = Respawn_Particle(spy, s_sRespawnCopied[spy]);
	if (entity != -1)
	{
		s_iRespawnCopy[spy] = EntIndexToEntRef(entity);
		SDKHook(entity, SDKHook_SetTransmit, Hook_DisguiseTransmit);
	}
}

/** Only the enemies of the Spy get it, and `hideEffects` hides it like the real one. */
public Action Hook_DisguiseTransmit(int entity, int viewer)
{
	Effects_SetFlags(entity);
	int spy = GetEntPropEnt(entity, Prop_Send, "m_hOwnerEntity");
	if (!Cosmetics_IsHuman(viewer) || spy <= 0 || spy > MaxClients || !IsClientInGame(spy)
		|| !Titan_DisguiseSentTo(spy, viewer) || !Titan_ShowsDisguise(spy))
	{
		return Plugin_Handled;
	}
	return g_bHideEffects[viewer] ? Plugin_Handled : Plugin_Continue;
}
