import type { ServersClient, ServersConfig } from './servers';

/** The npm package of the Rulewarden MCP server. */
export const RULEWARDEN_MCP = '@abishek-0412/rulewarden-mcp';
const NAME = 'rulewarden';

/** Whether a server in the shared list already runs the Rulewarden MCP server, under any name. */
export const hasRulewarden = (config: ServersConfig) =>
  Object.values(config.servers).some((s) => s.transport === 'stdio' && s.args.includes(RULEWARDEN_MCP));

/** Whether the shared MCP server list has Rulewarden. */
export async function rulewardenAdded(api: ServersClient): Promise<boolean> {
  return hasRulewarden((await api.load()).config);
}

/** Adds the Rulewarden preset to the shared MCP server list, once. Syncing to the agents stays a reviewed step. */
export async function addRulewarden(api: ServersClient): Promise<void> {
  const { version, config, presets } = await api.load();
  const preset = presets[NAME];
  if (hasRulewarden(config)) return;
  if (config.servers[NAME]) throw new Error('Another server is already named rulewarden. Rename it on MCP servers first.');
  if (!preset) throw new Error('This version of Keelson has no Rulewarden preset');
  await api.save(version, { ...config, servers: { ...config.servers, [NAME]: structuredClone(preset.spec) } });
}
