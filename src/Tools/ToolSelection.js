/**
 * Splits the tool registry into what an instance registers and what it advertises.
 *
 * MEMORY_TOOLS        Allowlist. Tools outside it are dropped from the registry,
 *                     so they are absent from tools/list and rejected by
 *                     tools/call. Use it for a read-only instance.
 * MEMORY_HIDDEN_TOOLS Denylist. Tools stay registered and callable, they are only
 *                     left out of tools/list, so their schemas are never sent.
 *                     This saves tokens; it is not a security boundary.
 *
 * Maintenance tools are hidden by default. MEMORY_TOOLS takes precedence.
 */
export function selectTools(definitions, env = process.env) {
  const parseList = (value) =>
    (value ?? '').split(',').map(entry => entry.trim()).filter(Boolean);

  const allowed = parseList(env.MEMORY_TOOLS);
  const hidden = new Set(parseList(env.MEMORY_HIDDEN_TOOLS ?? 'topics,dreaming'));

  const registered = allowed.length === 0
    ? definitions
    : definitions.filter(tool => allowed.includes(tool.name));

  return {
    registered,
    advertised: registered.filter(tool => !hidden.has(tool.name))
  };
}
