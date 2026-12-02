// Discord's built-in AutoMod, set up in one command. These rules run on Discord's side, so they keep
// working even if the bot is offline, and they count toward the bot's "Uses AutoMod" badge.
import {
  AutoModerationActionType as Action,
  AutoModerationRuleEventType as Event,
  AutoModerationRuleKeywordPresetType as Preset,
  AutoModerationRuleTriggerType as Trigger,
  ChannelType,
  EmbedBuilder,
  PermissionFlagsBits,
  SlashCommandBuilder,
} from "discord.js";
import { COLORS, EPHEMERAL, UserError, requireGuild } from "../util.js";

const PREFIX = "RO3L0X • ";
const INVITE_RE = "(discord\\.gg|discord(app)?\\.com/invite|dsc\\.gg)/[a-z0-9-]+";
const LINK_RE = "https?://[^\\s]+";
// Phrases common in Discord scam / phishing messages.
const SCAM_WORDS = [
  "free nitro", "nitro for free", "free discord nitro", "steam gift", "steamcommunity.ru", "discord-nitro", "dlscord", "disc0rd",
  "claim your nitro", "airdrop", "free robux", "robux generator", "@everyone free", "i'm leaving cs", "csgo skins giveaway",
];

const def = {
  presets: () => ({ name: "Bad words filter", eventType: Event.MessageSend, triggerType: Trigger.KeywordPreset, triggerMetadata: { presets: [Preset.Profanity, Preset.SexualContent, Preset.Slurs] } }),
  spam: () => ({ name: "Spam filter", eventType: Event.MessageSend, triggerType: Trigger.Spam }),
  mentions: (limit) => ({ name: "Mention spam", eventType: Event.MessageSend, triggerType: Trigger.MentionSpam, triggerMetadata: { mentionTotalLimit: limit, mentionRaidProtectionEnabled: true }, timeoutable: true }),
  invites: () => ({ name: "Invite links", eventType: Event.MessageSend, triggerType: Trigger.Keyword, triggerMetadata: { regexPatterns: [INVITE_RE] }, timeoutable: true }),
  links: (allowed) => ({ name: "Links", eventType: Event.MessageSend, triggerType: Trigger.Keyword, triggerMetadata: { regexPatterns: [LINK_RE], allowList: allowed.map((d) => `*${d}*`) }, timeoutable: true }),
  scams: () => ({ name: "Scam & phishing", eventType: Event.MessageSend, triggerType: Trigger.Keyword, triggerMetadata: { keywordFilter: SCAM_WORDS.map((w) => `*${w}*`) }, timeoutable: true }),
  words: (words) => ({ name: "Blocked words", eventType: Event.MessageSend, triggerType: Trigger.Keyword, triggerMetadata: { keywordFilter: words }, timeoutable: true }),
  names: () => ({ name: "Name filter", eventType: Event.MemberUpdate, triggerType: Trigger.MemberProfile, triggerMetadata: { regexPatterns: [INVITE_RE] }, profile: true }),
};

function actionsFor(d, { alertChannelId, timeoutMinutes, message }) {
  if (d.profile) return [{ type: Action.BlockMemberInteraction }];
  const actions = [{ type: Action.BlockMessage, metadata: { customMessage: (message || "Blocked by AutoMod.").slice(0, 150) } }];
  if (alertChannelId) actions.push({ type: Action.SendAlertMessage, metadata: { channel: alertChannelId } });
  if (timeoutMinutes && d.timeoutable) actions.push({ type: Action.Timeout, metadata: { durationSeconds: Math.min(timeoutMinutes * 60, 2_419_200) } });
  return actions;
}

async function ourRules(guild) {
  const all = await guild.autoModerationRules.fetch();
  return { all, ours: all.filter((r) => r.creatorId === guild.client.user.id && r.name.startsWith(PREFIX)) };
}

/** Create or update one of our rules (matched by name). Returns a status line. */
async function upsert(guild, ours, d, opts) {
  const name = PREFIX + d.name;
  const data = {
    name,
    eventType: d.eventType,
    triggerType: d.triggerType,
    triggerMetadata: d.triggerMetadata,
    actions: actionsFor(d, opts),
    enabled: true,
    exemptRoles: d.profile ? [] : opts.exemptRoles,
    reason: `AutoMod setup by ${opts.by}`,
  };
  const existing = ours.find((r) => r.name === name);
  try {
    if (existing) {
      const { triggerType, ...edit } = data; // trigger type can't change on an existing rule
      await existing.edit(edit);
      return `🔄 **${d.name}** updated`;
    }
    await guild.autoModerationRules.create(data);
    return `✅ **${d.name}** created`;
  } catch (err) {
    return `⚠️ **${d.name}**: ${err.rawError?.errors ? JSON.stringify(err.rawError.errors).slice(0, 150) : err.message}`;
  }
}

async function remove(ours, d) {
  const r = ours.find((x) => x.name === PREFIX + d.name);
  if (!r) return null;
  await r.delete("Turned off in AutoMod setup").catch(() => {});
  return `🗑️ **${d.name}** removed`;
}

const command = new SlashCommandBuilder()
  .setName("automod-discord")
  .setDescription("Set up Discord's built-in AutoMod (works even if the bot is offline)")
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .addSubcommand((s) =>
    s.setName("setup").setDescription("Create/update the recommended AutoMod rules in one go")
      .addChannelOption((o) => o.setName("alert_channel").setDescription("Where AutoMod posts what it blocked (recommended)").addChannelTypes(ChannelType.GuildText))
      .addBooleanOption((o) => o.setName("bad_words").setDescription("Block profanity, sexual content & slurs (default on)"))
      .addBooleanOption((o) => o.setName("spam").setDescription("Block suspected spam (default on)"))
      .addIntegerOption((o) => o.setName("mention_limit").setDescription("Block messages with this many mentions (default 5, 0 = off)").setMinValue(0).setMaxValue(50))
      .addBooleanOption((o) => o.setName("invites").setDescription("Block Discord invite links (default on)"))
      .addBooleanOption((o) => o.setName("scams").setDescription("Block common scam/phishing phrases (default on)"))
      .addBooleanOption((o) => o.setName("links").setDescription("Block ALL links (default off)"))
      .addStringOption((o) => o.setName("allowed_sites").setDescription("If links are blocked, allow these: youtube.com, twitch.tv").setMaxLength(300))
      .addBooleanOption((o) => o.setName("name_filter").setDescription("Stop members with invite links in their names from chatting (default on)"))
      .addIntegerOption((o) => o.setName("timeout_minutes").setDescription("Also timeout rule-breakers for this long (0 = no timeout)").setMinValue(0).setMaxValue(10080))
      .addRoleOption((o) => o.setName("exempt_role").setDescription("Role AutoMod should ignore (e.g. Staff)"))
      .addStringOption((o) => o.setName("message").setDescription("What blocked users see").setMaxLength(150)),
  )
  .addSubcommand((s) =>
    s.setName("words").setDescription("Your own blocked words/phrases")
      .addStringOption((o) => o.setName("add").setDescription("Words to block, comma separated").setMaxLength(1000))
      .addStringOption((o) => o.setName("remove").setDescription("Words to unblock, comma separated").setMaxLength(1000)),
  )
  .addSubcommand((s) => s.setName("status").setDescription("Show this server's AutoMod rules"))
  .addSubcommand((s) => s.setName("remove").setDescription("Delete all AutoMod rules this bot created"));

async function execute(i) {
  requireGuild(i);
  if (!i.guild.members.me.permissions.has(PermissionFlagsBits.ManageGuild)) {
    throw new UserError("I need the **Manage Server** permission to manage AutoMod. Re-invite me with the full-permission link or give my role Manage Server.");
  }
  const sub = i.options.getSubcommand();
  await i.deferReply({ flags: EPHEMERAL });
  const { all, ours } = await ourRules(i.guild);

  if (sub === "status") {
    const lines = [...all.values()].map((r) => `${r.enabled ? "🟢" : "⚪"} **${r.name}**${r.creatorId === i.client.user.id ? " (by me)" : ""}`);
    const e = new EmbedBuilder()
      .setColor(COLORS.main)
      .setTitle(`🛡️ AutoMod rules (${all.size})`)
      .setDescription(lines.join("\n") || "No AutoMod rules yet. Run `/automod-discord setup`.")
      .setFooter({ text: "Edit them anytime in Server Settings → AutoMod" });
    return i.editReply({ embeds: [e] });
  }

  if (sub === "remove") {
    let k = 0;
    for (const r of ours.values()) if (await r.delete(`Removed by ${i.user.username}`).then(() => true, () => false)) k++;
    return i.editReply(`🗑️ Deleted **${k}** AutoMod rule(s) I created. Rules made by others weren't touched.`);
  }

  const alertChannel = i.options.getChannel("alert_channel");
  const prevAlert = ours.find((r) => r.actions.some((a) => a.type === Action.SendAlertMessage))?.actions.find((a) => a.type === Action.SendAlertMessage)?.metadata.channelId;
  const opts = {
    alertChannelId: alertChannel?.id || prevAlert || null,
    // Keep the previous timeout when the option is left out.
    timeoutMinutes:
      i.options.getInteger("timeout_minutes") ??
      Math.round((ours.find((r) => r.actions.some((a) => a.type === Action.Timeout))?.actions.find((a) => a.type === Action.Timeout)?.metadata.durationSeconds || 0) / 60),
    message: i.options.getString("message"),
    exemptRoles: i.options.getRole("exempt_role") ? [i.options.getRole("exempt_role").id] : [],
    by: i.user.username,
  };

  if (sub === "words") {
    const parse = (s) => (s || "").split(",").map((w) => w.trim().toLowerCase()).filter(Boolean);
    const current = ours.find((r) => r.name === PREFIX + "Blocked words")?.triggerMetadata.keywordFilter || [];
    const set = new Set(current);
    for (const w of parse(i.options.getString("add"))) set.add(w.slice(0, 60));
    for (const w of parse(i.options.getString("remove"))) set.delete(w);
    const words = [...set].slice(0, 1000);
    if (!words.length) {
      const removed = await remove(ours, def.words([]));
      return i.editReply(removed ? "🗑️ No blocked words left, so I removed that rule." : "Give some words with `add:`.");
    }
    const status = await upsert(i.guild, ours, def.words(words), opts);
    return i.editReply(`${status}\n🚫 Blocking **${words.length}** word(s): ||${words.join(", ").slice(0, 1500)}||`);
  }

  // setup
  const on = (name, dflt) => i.options.getBoolean(name) ?? dflt;
  const mentionLimit = i.options.getInteger("mention_limit") ?? 5;
  const allowed = (i.options.getString("allowed_sites") || "").split(",").map((s) => s.trim().replace(/^https?:\/\//, "").replace(/\/.*$/, "").toLowerCase()).filter(Boolean);
  const plan = [
    [on("bad_words", true), def.presets()],
    [on("spam", true), def.spam()],
    [mentionLimit > 0, def.mentions(mentionLimit)],
    [on("invites", true), def.invites()],
    [on("scams", true), def.scams()],
    [on("links", false), def.links(allowed)],
    [on("name_filter", true), def.names()],
  ];
  const results = [];
  for (const [enabled, d] of plan) {
    const line = enabled ? await upsert(i.guild, ours, d, opts) : await remove(ours, d);
    if (line) results.push(line);
  }
  const after = (await ourRules(i.guild)).ours.size;
  const e = new EmbedBuilder()
    .setColor(COLORS.ok)
    .setTitle("🛡️ Discord AutoMod is set up")
    .setDescription(results.join("\n"))
    .addFields(
      { name: "Active rules by RO3L0X", value: String(after), inline: true },
      { name: "Alerts", value: opts.alertChannelId ? `<#${opts.alertChannelId}>` : "Off (add `alert_channel`)", inline: true },
      { name: "Timeout", value: opts.timeoutMinutes ? `${opts.timeoutMinutes} min` : "Off", inline: true },
    )
    .setFooter({ text: "These run on Discord itself, so they work even if the bot is offline. Add your own words with /automod-discord words." });
  return i.editReply({ embeds: [e] });
}

export default { name: "nativeautomod", commands: [command], execute: { "automod-discord": execute } };
