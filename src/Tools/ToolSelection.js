/**
 * Splits the tool registry into what an instance registers and what it advertises.
 *
 * MEMORY_TOOLS        Allowlist. Tools outside it are dropped from the registry,
 *                     so they are absent from tools/list and rejected by
 *                     tools/call. Use it for a read-only instance.
 * MEMORY_HIDDEN_TOOLS Denylist. Tools stay registered and callable, they are only
 *                     left out of tools/list, so their schemas are never sent.
 *                     This saves tokens; it is not a security boundary.
 * MEMORY_TOOL_PREFIX  Optional prefix for every registered tool name: "valerie_"
 *                     turns "add" into "valerie_add". Meant for setups where
 *                     several instances of this server are attached to the same
 *                     client - an MCP-to-OpenAPI proxy turns the name into a path
 *                     segment, so the tool names stay self-describing instead of
 *                     being distinguished only by the order in which the client
 *                     happened to load the connectors.
 *
 * Maintenance tools are hidden by default. MEMORY_TOOLS takes precedence.
 * MEMORY_TOOLS and MEMORY_HIDDEN_TOOLS always name tools without the prefix.
 */
export function selectTools(definitions, env = process.env) {
  const parseList = (value) =>
    (value ?? '').split(',').map(entry => entry.trim()).filter(Boolean);

  const allowed = parseList(env.MEMORY_TOOLS);
  const hidden = new Set(parseList(env.MEMORY_HIDDEN_TOOLS ?? 'topics,dreaming'));
  const prefix = (env.MEMORY_TOOL_PREFIX ?? '').trim();

  const selected = allowed.length === 0
    ? definitions
    : definitions.filter(tool => allowed.includes(tool.name));

  // Applied after selection, so the allow/hide lists keep using plain names,
  // and before registration, so tools/list and tools/call agree on one name.
  const rename = (tool) => (prefix ? { ...tool, name: `${prefix}${tool.name}` } : tool);

  return {
    registered: selected.map(rename),
    advertised: selected.filter(tool => !hidden.has(tool.name)).map(rename)
  };
}
