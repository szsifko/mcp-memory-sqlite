import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { zodToJsonSchema } from 'zod-to-json-schema';
import { z } from 'zod';
import { InstallerDatastore } from './Datastore/InstallerDatastore.js';
import { MemoryDatastore } from './Datastore/MemoryDatastore.js';
import { ToolDefinitions } from './Tools/ToolDefinitions.js';
import { selectTools } from './Tools/ToolSelection.js';
import { Config } from './Config.js';

new InstallerDatastore(Config.DB_PATH);
const repo = new MemoryDatastore(Config.DB_PATH);
const context = { repo };

const server = new Server(
  { name: Config.MCP_SERVER_NAME, version: Config.MCP_SERVER_VERSION },
  { capabilities: { tools: {} } }
);

// MEMORY_TOOLS narrows the registry, MEMORY_HIDDEN_TOOLS only trims what is
// advertised. See ToolSelection.js for the difference.
const { registered, advertised } = selectTools(ToolDefinitions);

const handlers = new Map(registered.map(t => [t.name, t.handler]));

// Drop the JSON Schema dialect marker: MCP clients do not need it, and it would
// otherwise be repeated in every advertised tool definition.
function toInputSchema(schema) {
  const json = zodToJsonSchema(schema);
  delete json.$schema;
  return json;
}

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: advertised.map(t => ({
    name: t.name,
    description: t.description,
    inputSchema: toInputSchema(t.inputSchema)
  }))
}));

server.setRequestHandler(CallToolRequestSchema, async (req) => {
  const { name, arguments: args } = req.params;
  const handler = handlers.get(name);
  if (!handler) return { content: [{ type: 'text', text: `Error: Unknown tool ${name}` }], isError: true };

  try {
    const result = await handler(args, context);
    return { content: [{ type: 'text', text: JSON.stringify(result) }] };
  } catch (e) {
    return {
      content: [{ type: 'text', text: e instanceof z.ZodError ? `Validation Error: ${e.message}` : `Error: ${e.message}` }],
      isError: true
    };
  }
});

// Release DB locks on exit. SIGINT/SIGTERM are Unix-only; process.on('exit') covers all platforms.
process.on('exit', () => repo.close());

await server.connect(new StdioServerTransport());
