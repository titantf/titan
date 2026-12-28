// The functions of SMLib's clients.inc that JSE Tracker calls (titantf/titan#3540).
#if defined _smlib_clients_included
 #endinput
#endif
#define _smlib_clients_included

stock bool Client_IsValid(int client)
{
	return client > 0 && client <= MaxClients && IsClientConnected(client);
}

stock int Client_GetCount(bool inGameOnly = true, bool countBots = true)
{
	int count = 0;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (IsClientConnected(i) && (!inGameOnly || IsClientInGame(i)) && (countBots || !IsFakeClient(i)))
		{
			count++;
		}
	}
	return count;
}
