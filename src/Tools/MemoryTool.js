import { Schemas } from '../Utils/Schemas.js';

const fts = (t) => t.replace(/[^\p{L}\p{N}]/gu, ' ').trim().split(/\s+/).slice(0, 8).join(' ');

// Apply text operations to memory content. Throws on any mismatch,
// so a failed operation can never masquerade as success.
function applyOperations(text, operations) {
  let out = text;
  for (const op of operations) {
    if (op.action !== 'replace' && op.action !== 'replace_text') {
      throw new Error(`Unknown operation action: ${op.action}`);
    }
    if (op.find !== undefined) {
      // Guard applies to both find paths (single occurrence and replace_all).
      if (op.expected !== undefined && !out.includes(op.expected)) {
        throw new Error('replace_text: expected text not found in content (changed meanwhile).');
      }
      if (op.replace_all) {
        if (!out.includes(op.find)) {
          throw new Error('replace_text: find text not found in content.');
        }
        out = out.split(op.find).join(op.content);
      } else {
        let idx = -1, from = 0;
        for (let i = 0; i <= (op.occurrence ?? 0); i++) {
          idx = out.indexOf(op.find, from);
          if (idx === -1) {
            throw new Error('replace_text: find text not found in content.');
          }
          from = idx + 1;
        }
        out = out.slice(0, idx) + op.content + out.slice(idx + op.find.length);
      }
    } else if (op.start !== undefined && op.end !== undefined) {
      if (op.start > op.end || op.end > out.length) {
        throw new Error('replace_text: invalid start/end range.');
      }
      if (op.expected !== undefined && out.slice(op.start, op.end) !== op.expected) {
        throw new Error('replace_text: expected text does not match content (changed meanwhile).');
      }
      out = out.slice(0, op.start) + op.content + out.slice(op.end);
    } else {
      throw new Error('Operation needs either find or start+end.');
    }
  }
  return out;
}

export const MemoryTools = [
  {
    name: 'add',
    description: 'Store a new memory. Checks for duplicates in the same topic first.',
    inputSchema: Schemas.add,
    handler: async (args, { repo }) => {
      const data = { topic: 'general', keywords: '', importance: 3, ...args };
      const q = fts(data.content);
      if (q) {
        const ex = repo.searchInTopic(q, data.topic);
        if (ex) return { success: false, duplicate: true, existing_id: ex.id, message: 'Similar entry exists.' };
      }
      return { success: true, id: repo.add(data).lastInsertRowid };
    }
  },
  {
    name: 'update',
    description: 'Update content, keywords, topic or importance of a memory by ID. Use operations for targeted text edits (replace_text with find, or start/end offsets). Setting topic moves the entry (useful to consolidate inconsistently-named topics).',
    inputSchema: Schemas.update,
    handler: async (args, { repo }) => {
      const existing = repo.getById(args.id);
      if (!existing) throw new Error(`Memory #${args.id} not found.`);

      let content = args.content ?? null;
      if (args.operations && args.operations.length > 0) {
        if (content !== null) {
          throw new Error('Provide either content or operations, not both.');
        }
        content = applyOperations(existing.content, args.operations);
      }

      repo.update({
        id: args.id,
        topic: args.topic ?? null,
        content,
        keywords: args.keywords ?? null,
        importance: args.importance ?? null
      });

      const row = repo.getById(args.id);
      return {
        success: true,
        id: args.id,
        changed: row.content !== existing.content || row.topic !== existing.topic,
        content_length: row.content.length
      };
    }
  },
  {
    name: 'delete',
    description: 'Delete a memory by ID.',
    inputSchema: Schemas.delete,
    handler: async (args, { repo }) => {
      if (!repo.getById(args.id)) throw new Error(`Memory #${args.id} not found.`);
      repo.delete(args.id);
      return { success: true, id: args.id };
    }
  },
  {
    name: 'get',
    description: 'Fetch a single memory by ID.',
    inputSchema: Schemas.get,
    handler: async (args, { repo }) => {
      const row = repo.getById(args.id);
      if (!row) throw new Error(`Memory #${args.id} not found.`);
      return { success: true, memory: row };
    }
  },
  {
    name: 'list',
    description: 'List memories. SESSION START: call list(topic="_bootstrap",limit=1) first — contains identity, workflow rules, and memory_map with exact record IDs.',
    inputSchema: Schemas.list,
    handler: async (args, { repo }) => {
      const d = { limit: 50, ...args };
      const rows = repo.list(d);
      return { success: true, count: rows.length, memories: rows };
    }
  },
  {
    name: 'search',
    description: 'Full-text search across content, topic and keywords.',
    inputSchema: Schemas.search,
    handler: async (args, { repo }) => {
      const q = fts(args.query);
      return { success: true, memories: repo.search(q ? `"${q}"` : '', args.limit || 20) };
    }
  },
  {
    name: 'topics',
    description: 'List all topics. Fallback only — prefer list(topic="_bootstrap",limit=1) at session start.',
    inputSchema: Schemas.topics,
    handler: async (_, { repo }) => ({ success: true, topics: repo.listTopics() })
  }
];
