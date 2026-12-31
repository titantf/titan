// titan-autoplay: a taunt holds its player in place, and a looping one (a dance, waiting for a partner) never ends by
// itself. A player went AFK in one, and the bot stood in the spawn room of Orange Transport for 29 minutes (#1417).
// So the bot ends the taunt it finds when it takes over, and later each one that lasts too long.

#define TAUNT_LONG 10.0       // a taunt that begins while the bot plays gets this long: a short one ends by itself
#define TAUNT_DANCE 1157      // Kazotsky Kick: loops, and walks
#define TAUNT_PARTNER 1106    // Square Dance: waits for a partner, stands

static float s_flTauntUntil[MAXPLAYERS + 1]; // a taunt may go on until then
static int s_iTauntBegan;                    // trial: bots that taunted at the start
static int s_iTauntEnds;                     // taunts ended here

/** The bot takes over: a taunt that runs now ends at once. */
void Taunt_Reset(int client)
{
	s_flTauntUntil[client] = 0.0;
}

/** The player still taunts and may finish: no keys now. Ends a taunt that goes on for too long. */
bool Taunt_Holds(int client)
{
	if (!TF2_IsPlayerInCondition(client, TFCond_Taunting))
	{
		s_flTauntUntil[client] = GetGameTime() + TAUNT_LONG;
		return false;
	}
	if (GetGameTime() < s_flTauntUntil[client])
	{
		return true;
	}
	int item = GetEntProp(client, Prop_Send, "m_iTauntItemDefIndex");
	TF2_RemoveCondition(client, TFCond_Taunting);
	bool ended = !TF2_IsPlayerInCondition(client, TFCond_Taunting);
	s_iTauntEnds += ended ? 1 : 0;
	if (ended && !IsFakeClient(client))
	{
		LogMessage("autoplay ended the taunt %d of %L (#1417)", item, client);
	}
	return false;
}

/** Trial: the bot starts a looping taunt, as a player who goes AFK in one. TF2 refuses it in the air and without room. */
void Taunt_Begin(int client)
{
	static Handle call;
	if (call == null)
	{
		GameData conf = new GameData("tf2.titan");
		StartPrepSDKCall(SDKCall_Player);
		PrepSDKCall_SetFromConf(conf, SDKConf_Signature, "CTFPlayer::PlayTauntSceneFromItem");
		PrepSDKCall_AddParameter(SDKType_PlainOldData, SDKPass_Plain);
		PrepSDKCall_SetReturnInfo(SDKType_Bool, SDKPass_Plain);
		call = EndPrepSDKCall();
		delete conf;
	}
	int entity = call != null && Trial_IsBot(client) && IsPlayerAlive(client) ? CreateEntityByName("tf_wearable_vm") : -1;
	if (entity == -1)
	{
		return;
	}
	// As in titan-consumables/conga.sp: the item only carries the number of the taunt, nobody wears it.
	SetEntProp(entity, Prop_Send, "m_iItemDefinitionIndex", client % 2 == 0 ? TAUNT_DANCE : TAUNT_PARTNER);
	SetEntProp(entity, Prop_Send, "m_bInitialized", 1);
	SetEntProp(entity, Prop_Send, "m_iEntityQuality", 6);
	SetEntProp(entity, Prop_Send, "m_iEntityLevel", 1);
	DispatchSpawn(entity);
	SDKCall(call, client, GetEntityAddress(entity) + view_as<Address>(FindSendPropInfo("CTFWearable", "m_Item")));
	RemoveEntity(entity);
	s_iTauntBegan += TF2_IsPlayerInCondition(client, TFCond_Taunting) ? 1 : 0;
}

/** Trial: the taunts of this stretch. */
void Taunt_Report()
{
	LogMessage("trial taunts: %d bots began one, %d ended by the bot", s_iTauntBegan, s_iTauntEnds);
	s_iTauntBegan = 0;
	s_iTauntEnds = 0;
}
