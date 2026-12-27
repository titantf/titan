// Low Performance Mode (titan/lowperf.inc, titantf/titan#1646): such a player is not sent the pets, their parts
// and their particles. The entities get a SetTransmit hook only while such a player is on the server, so without
// one a pet costs nothing more. Pets already out are hooked when the first one comes.
// The same hook hides the pets of the others in a Single Player round of Slender Fortress (alone.sp, #2965).

#include <titan/lowperf>

static bool s_Low[MAXPLAYERS + 1];
static int s_PetOf[TITAN_ENTITY_SLOTS]; // whose pet a hooked entity is, or belongs to
static int s_LowCount;
static bool s_NoEffects[MAXPLAYERS + 1]; // the setting hideEffects, for the Unusual effects and titles (title.sp, #1949)

void LowPerf_Read(int client)
{
	bool known = g_Api && !IsFakeClient(client);
	int hides;
	s_NoEffects[client] = known && TitanAPI_GetSetting(client, "hideEffects", hides) && hides != 0;
	LowPerf_Set(client, known && Titan_IsLowPerformance(client));
}

/** The player left. */
void LowPerf_Forget(int client)
{
	s_NoEffects[client] = false;
	LowPerf_Set(client, false);
}

bool LowPerf_Is(int client)
{
	return s_Low[client];
}

/** The player wants to see no particle effects. */
bool LowPerf_NoEffects(int client)
{
	return s_NoEffects[client];
}

static void LowPerf_Set(int client, bool low)
{
	if (s_Low[client] == low)
		return;
	s_Low[client] = low;
	s_LowCount += low ? 1 : -1;
	if (low && s_LowCount == 1)
		LowPerf_HookAll();
}

/** The pets that are out, with all that belongs to them: hooked while somebody is not sent them, else not. */
void LowPerf_HookAll()
{
	for (int i = 1; i <= MaxClients; i++)
	{
		LowPerf_HookRef(i, g_PetRef[i]);
		LowPerf_HookRef(i, g_ParticleRef[i]);
		for (int n = 0; n < ACT_PARTS; n++)
			LowPerf_HookRef(i, g_Act[i].part[n]);
		Hats_LowPerf(i);
	}
}

/** Every new pet, part, hat and particle. */
void LowPerf_Hook(int client, int entity)
{
	if ((s_LowCount == 0 && !Alone_On()) || !Titan_EntSlot(entity))
		return;
	s_PetOf[entity] = client;
	SDKHook(entity, SDKHook_SetTransmit, Hook_PetTransmit);
}

void LowPerf_HookRef(int client, int ref)
{
	int entity = ref == 0 || ref == INVALID_ENT_REFERENCE ? -1 : EntRefToEntIndex(ref);
	if (entity <= MaxClients)
		return;
	SDKUnhook(entity, SDKHook_SetTransmit, Hook_PetTransmit); // from an earlier such player or round
	LowPerf_Hook(client, entity);
}

public Action Hook_PetTransmit(int entity, int viewer)
{
	Titan_LetHookDecide(entity);
	if (viewer < 1 || viewer > MaxClients)
		return Plugin_Continue;
	return s_Low[viewer] || Alone_Hides(s_PetOf[entity], viewer) ? Plugin_Handled : Plugin_Continue;
}
