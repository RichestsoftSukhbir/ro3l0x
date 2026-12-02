// Registers slash commands with Discord.
//   npm run deploy      → GLOBAL commands (every server; needed for the "Supports Commands" badge).
//                          Also clears any test copies on GUILD_ID so nothing shows twice.
//   npm run deploy:dev  → only on GUILD_ID (updates instantly, handy while testing).
import "dotenv/config";
import { REST, Routes } from "discord.js";
import { allCommands } from "./features/index.js";

const { DISCORD_TOKEN, CLIENT_ID, GUILD_ID } = process.env;
if (!DISCORD_TOKEN || !CLIENT_ID) {
  console.error("Missing DISCORD_TOKEN or CLIENT_ID in .env");
  process.exit(1);
}

const dev = process.argv.includes("--dev");
const rest = new REST().setToken(DISCORD_TOKEN);
const body = allCommands().map((c) => c.toJSON());

try {
  if (dev) {
    if (!GUILD_ID) throw new Error("Set GUILD_ID in .env to use deploy:dev");
    const r = await rest.put(Routes.applicationGuildCommands(CLIENT_ID, GUILD_ID), { body });
    console.log(`Registered ${r.length} commands on server ${GUILD_ID} only (dev mode).`);
  } else {
    const r = await rest.put(Routes.applicationCommands(CLIENT_ID), { body });
    console.log(`Registered ${r.length} commands globally (all servers).`);
    if (GUILD_ID) {
      await rest.put(Routes.applicationGuildCommands(CLIENT_ID, GUILD_ID), { body: [] });
      console.log(`Cleared the test copies on server ${GUILD_ID} so commands don't appear twice.`);
    }
  }
} catch (err) {
  console.error("Failed to register commands:", err.message);
  process.exit(1);
}
