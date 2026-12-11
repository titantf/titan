// titan-server: website/RCON broadcasts (legacy titan/global.sp). Server
// commands `sm_ga_chat <text>` and `sm_ga_center <text>` show a message to
// everyone. The text comes from the website (RCON), so it is sanitised and
// printed as an argument, never as a format string ({color} tags are dropped).

void Broadcast_Init()
{
	RegServerCmd("sm_ga_chat", Command_GlobalChat, "Broadcast a chat message to everyone.");
	RegServerCmd("sm_ga_center", Command_GlobalCenter, "Broadcast a center message to everyone.");
}

public Action Command_GlobalChat(int args)
{
	char message[254];
	GetCmdArgString(message, sizeof(message));
	StripQuotes(message);
	TitanAPI_SanitizeRemoteText(message, sizeof(message));
	PrintToChatAll("%s", message);
	return Plugin_Handled;
}

public Action Command_GlobalCenter(int args)
{
	char message[254];
	GetCmdArgString(message, sizeof(message));
	StripQuotes(message);
	TitanAPI_SanitizeRemoteText(message, sizeof(message));
	PrintCenterTextAll("%s", message);
	return Plugin_Handled;
}
