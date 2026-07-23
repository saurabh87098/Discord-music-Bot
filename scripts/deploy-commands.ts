/**
 * Phoenix — Slash Command Deployment Script
 * ============================================================
 *
 * THE SINGLE SOURCE OF TRUTH for slash command registration.
 *
 * How it works:
 *   - If DISCORD_GUILD_ID is set  → guild-scoped (instant, development)
 *   - If DISCORD_GUILD_ID is unset → global (up to 1 hour, production)
 *
 * Registration is IDEMPOTENT: running this script twice produces
 * the same result as running it once. Discord's PUT endpoint
 * replaces all commands atomically.
 *
 * Flags:
 *   (none)          Deploy commands to the configured scope
 *   --clear-global  Wipe GLOBAL commands only (then exit)
 *   --clear-guild   Wipe GUILD commands only (then exit)
 *   --clear-all     Wipe BOTH global + guild commands (then exit)
 *
 * Usage:
 *   npm run commands:deploy
 *   npm run commands:deploy -- --clear-all
 *   npm run commands:deploy -- --clear-global
 *   npm run commands:deploy -- --clear-guild
 *
 * NOTE: This script is called once by dev.sh BEFORE the bot starts.
 *       Commands are NEVER registered inside the bot's ready event.
 */

import 'dotenv/config';
import { readdir, stat } from 'node:fs/promises';
import { join, resolve, basename } from 'node:path';
import { pathToFileURL } from 'node:url';

import { REST, Routes } from 'discord.js';

import type { SlashCommand } from '../src/bot-types/Command.js';
import { env } from '../src/config/env.js';

// ── CLI flags ─────────────────────────────────────────────────────────────────
const ARGS = process.argv.slice(2);
const CLEAR_ALL = ARGS.includes('--clear-all');
const CLEAR_GLOBAL = ARGS.includes('--clear-global') || CLEAR_ALL;
const CLEAR_GUILD = ARGS.includes('--clear-guild') || CLEAR_ALL;

// ── REST client ───────────────────────────────────────────────────────────────
const rest = new REST({ version: '10' }).setToken(env.DISCORD_TOKEN);

// ── Separator helper ──────────────────────────────────────────────────────────
const SEP = '-'.repeat(60);

// ── File discovery ────────────────────────────────────────────────────────────
async function getCommandFiles(dir: string): Promise<string[]> {
  const files: string[] = [];
  let entries: string[];

  try {
    entries = await readdir(dir);
  } catch {
    return files;
  }

  for (const entry of entries) {
    const full = join(dir, entry);
    const s = await stat(full);
    if (s.isDirectory()) {
      files.push(...(await getCommandFiles(full)));
    } else if ((entry.endsWith('.ts') || entry.endsWith('.js')) && !entry.startsWith('index')) {
      files.push(full);
    }
  }

  return files;
}

// ── Clear helpers ─────────────────────────────────────────────────────────────
async function clearGlobalCommands(): Promise<void> {
  console.log(`\nClearing GLOBAL application commands...`);
  await rest.put(Routes.applicationCommands(env.DISCORD_CLIENT_ID), { body: [] });
  console.log(`✅ Global commands cleared.\n`);
}

async function clearGuildCommands(guildId: string): Promise<void> {
  console.log(`\nClearing GUILD commands for: ${guildId}...`);
  await rest.put(Routes.applicationGuildCommands(env.DISCORD_CLIENT_ID, guildId), { body: [] });
  console.log(`✅ Guild commands cleared.\n`);
}

// ── Main deploy ───────────────────────────────────────────────────────────────
async function deploy(): Promise<void> {
  console.log(`\n${SEP}`);
  console.log('  Phoenix — Slash Command Deployment');
  console.log(`${SEP}\n`);

  // ── Clear-only mode ────────────────────────────────────────────────────────
  if (CLEAR_GLOBAL || CLEAR_GUILD) {
    console.log('⚠️  Running in CLEAR mode — no commands will be deployed.\n');

    if (CLEAR_GLOBAL) {
      await clearGlobalCommands();
    }

    if (CLEAR_GUILD) {
      if (!env.DISCORD_GUILD_ID) {
        console.error('❌ --clear-guild requires DISCORD_GUILD_ID to be set in .env');
        process.exit(1);
      }
      await clearGuildCommands(env.DISCORD_GUILD_ID);
    }

    console.log(`${SEP}`);
    console.log('✅ Clear operation complete. No deployment performed.');
    console.log(`   Run without --clear flags to deploy commands.`);
    console.log(`${SEP}\n`);
    return;
  }

  // ── Step 1: Discover command files ────────────────────────────────────────
  console.log('Scanning command files...\n');
  const commandsDir = resolve('src/commands');
  const files = await getCommandFiles(commandsDir);
  console.log(`Found ${files.length} command file(s).`);

  // ── Step 2: Load commands and detect duplicates ───────────────────────────
  const commandMap = new Map<string, { json: unknown; filePath: string }>();
  const duplicates: { name: string; files: string[] }[] = [];
  const duplicateNames = new Map<string, string[]>();

  for (const file of files) {
    let module: { command?: SlashCommand };
    try {
      module = (await import(pathToFileURL(file).href)) as { command?: SlashCommand };
    } catch (importErr: any) {
      console.error(`❌ Failed to import: ${file}`);
      console.error(`   ${importErr?.message ?? importErr}`);
      process.exit(1);
    }

    if (!module.command) continue;

    const name = module.command.data.name;

    if (commandMap.has(name)) {
      // Track all files containing this duplicate name
      const existing = duplicateNames.get(name) ?? [commandMap.get(name)!.filePath];
      existing.push(file);
      duplicateNames.set(name, existing);
    } else {
      commandMap.set(name, { json: module.command.data.toJSON(), filePath: file });
    }
  }

  // ── Step 3: Abort on duplicates ──────────────────────────────────────────
  if (duplicateNames.size > 0) {
    console.error(`\n${SEP}`);
    console.error('❌  DUPLICATE COMMANDS DETECTED — Deployment aborted.');
    console.error(`${SEP}\n`);

    for (const [cmdName, filePaths] of duplicateNames.entries()) {
      console.error(`Duplicate Command:`);
      console.error(`  Name: /${cmdName}`);
      console.error(`  Found in:`);
      filePaths.forEach((fp) => console.error(`    - ${fp}`));
      console.error('');
    }

    console.error('  Reason: Discord requires unique command names per application.');
    console.error('  Fix:    Remove or rename the duplicate command files listed above.\n');
    console.error(`${SEP}\n`);
    process.exit(1);
  }

  const commandData = Array.from(commandMap.values()).map((c) => c.json);
  const commandNames = Array.from(commandMap.keys());

  console.log(`Loaded ${commandData.length} command(s) — no duplicates.\n`);
  console.log('Commands to register:');
  commandNames.forEach((name) => console.log(`  • /${name}`));

  // ── Step 4: Register to EXACTLY ONE scope ────────────────────────────────
  console.log('');

  if (env.DISCORD_GUILD_ID) {
    // ── Guild-scoped (development / instant) ──────────────────────────────
    console.log(`Registering Guild Commands...`);
    console.log(`Guild ID: ${env.DISCORD_GUILD_ID}\n`);

    await rest.put(Routes.applicationGuildCommands(env.DISCORD_CLIENT_ID, env.DISCORD_GUILD_ID), {
      body: commandData,
    });

    console.log(`${SEP}`);
    console.log(`✅ Successfully registered ${commandData.length} command(s) to guild.`);
    console.log(`   Guild ID:    ${env.DISCORD_GUILD_ID}`);
    console.log(`   Scope:       Guild (instant propagation)`);
    console.log(`   Idempotent:  Yes — safe to run again without creating duplicates`);
    console.log(`${SEP}\n`);
  } else {
    // ── Global (production / up to 1 hour) ───────────────────────────────
    console.log(`Registering Global Commands...`);
    console.log('Note: Global propagation can take up to 1 hour.\n');

    await rest.put(Routes.applicationCommands(env.DISCORD_CLIENT_ID), { body: commandData });

    console.log(`${SEP}`);
    console.log(`✅ Successfully registered ${commandData.length} command(s) globally.`);
    console.log(`   Scope:       Global (up to 1 hour propagation)`);
    console.log(`   Idempotent:  Yes — safe to run again without creating duplicates`);
    console.log(`${SEP}\n`);
  }

  console.log('Deployment completed successfully.\n');
}

deploy().catch((err: unknown) => {
  console.error('\n❌ Deployment failed:');
  console.error(err);
  process.exit(1);
});
