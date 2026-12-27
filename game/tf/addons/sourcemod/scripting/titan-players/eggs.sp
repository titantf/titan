// titan-players: pet eggs found while playing (#2001). The website rolls and
// gives the egg, then queues the `items.eggFound` notice for the server the
// player is on ({ name, quality, source }). The finder gets the chat line in
// the colour of the egg's rarity, a hint and a sound; a Legendary or Mythic egg
// is told to everyone. The website still shows it in its new items window.

void Eggs_OnFound(int client, JSONObject data)
{
	if (!Players_IsHuman(client) || data == null)
	{
		return;
	}
	char name[128], quality[32], source[32], color[16];
	if (!data.GetString("name", name, sizeof(name)) || !data.GetString("quality", quality, sizeof(quality)))
	{
		return;
	}
	if (!data.GetString("source", source, sizeof(source)))
	{
		source[0] = '\0';
	}
	TitanAPI_SanitizeRemoteText(name, sizeof(name));
	TitanAPI_SanitizeRemoteText(quality, sizeof(quality));
	TitanAPI_SanitizeRemoteText(source, sizeof(source));
	Titan_RemoveHexColors(name, sizeof(name));
	if (name[0] == '\0')
	{
		return;
	}
	LogMessage("titan-players: %L found a pet egg: %s (from %s, #2001)", client, name, source);
	TitanItems_RarityColor(quality, color, sizeof(color));
	if (Eggs_TellAll(quality))
	{
		char who[TITAN_CHAT_NAME_BYTES];
		TitanChat_StyledName(client, who, sizeof(who));
		Titan_PrintNamed(0, "\x01%s has found: \x07%s%s", who, color, name);
	}
	else
	{
		Titan_PrintPlain(client, "You have found: \x07%s%s", color, name);
	}
	PrintHintText(client, Setting_Get(client, "autoHatchEggs", 0) != 0
		? "You found a pet egg! It hatches by itself." // #2281
		: "You found a pet egg! Hatch it on titan.tf.");
	EmitSoundToClient(client, "ui/quest_alert.wav");
}
