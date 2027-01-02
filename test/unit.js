import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { InstallerDatastore } from '../src/Datastore/InstallerDatastore.js';
import { MemoryDatastore } from '../src/Datastore/MemoryDatastore.js';
import { ToolDefinitions } from '../src/Tools/ToolDefinitions.js';
import { selectTools } from '../src/Tools/ToolSelection.js';

// ---------------------------------------------------------------------------
// Helper: in-memory repo with schema created manually (no InstallerDatastore)
// ---------------------------------------------------------------------------

function makeRepo() {
  const repo = new MemoryDatastore(':memory:');
  repo.db.exec(`
    CREATE TABLE memories (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      topic       TEXT    NOT NULL DEFAULT 'general',
      content     TEXT    NOT NULL,
      keywords    TEXT    NOT NULL DEFAULT '',
      importance  INTEGER NOT NULL DEFAULT 3,
      created_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
      updated_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
    );
    CREATE VIRTUAL TABLE memories_fts
      USING fts5(content, topic, keywords, content='memories', content_rowid='id');
    CREATE TRIGGER tr_fts_ai AFTER INSERT ON memories BEGIN
      INSERT INTO memories_fts(rowid, content, topic, keywords)
        VALUES (new.id, new.content, new.topic, new.keywords);
    END;
    CREATE TRIGGER tr_fts_au AFTER UPDATE ON memories BEGIN
      INSERT INTO memories_fts(memories_fts, rowid, content, topic, keywords)
        VALUES ('delete', old.id, old.content, old.topic, old.keywords);
      INSERT INTO memories_fts(rowid, content, topic, keywords)
        VALUES (new.id, new.content, new.topic, new.keywords);
    END;
    CREATE TRIGGER tr_fts_ad AFTER DELETE ON memories BEGIN
      INSERT INTO memories_fts(memories_fts, rowid, content, topic, keywords)
        VALUES ('delete', old.id, old.content, old.topic, old.keywords);
    END;
  `);
  return repo;
}

// ---------------------------------------------------------------------------
// Test: InstallerDatastore — verifies schema is created correctly
// ---------------------------------------------------------------------------

function testInstaller() {
  console.log('--- InstallerDatastore ---');

  const dir  = mkdtempSync(join(tmpdir(), 'mcp-test-'));
  const path = join(dir, 'test.db');

  try {
    console.log(' - Running installer...');
    new InstallerDatastore(path);

    console.log(' - Verifying schema...');
    const repo = new MemoryDatastore(path);

    const tables = repo.db
      .prepare(`SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name`)
      .all()
      .map(r => r.name);

    assert.ok(tables.includes('memories'),     'table memories missing');
    assert.ok(tables.includes('memories_fts'), 'table memories_fts missing');

    const triggers = repo.db
      .prepare(`SELECT name FROM sqlite_master WHERE type = 'trigger' ORDER BY name`)
      .all()
      .map(r => r.name);

    assert.ok(triggers.includes('tr_fts_ai'), 'trigger tr_fts_ai missing');
    assert.ok(triggers.includes('tr_fts_au'), 'trigger tr_fts_au missing');
    assert.ok(triggers.includes('tr_fts_ad'), 'trigger tr_fts_ad missing');

    repo.close();
    console.log(' ✓ InstallerDatastore OK');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// ---------------------------------------------------------------------------
// Test: tool selection — allowlist vs hidden list
// ---------------------------------------------------------------------------

function testToolSelection() {
  console.log('--- ToolSelection ---');

  const names = (tools) => tools.map(t => t.name).sort();
  const all = ['add', 'delete', 'dreaming', 'get', 'list', 'search', 'topics', 'update'];

  console.log(' - defaults...');
  const byDefault = selectTools(ToolDefinitions, {});
  assert.deepEqual(names(byDefault.registered), all, 'everything should be registered by default');
  assert.deepEqual(
    names(byDefault.advertised),
    ['add', 'delete', 'get', 'list', 'search', 'update'],
    'maintenance tools should not be advertised by default'
  );

  console.log(' - empty hidden list...');
  const everything = selectTools(ToolDefinitions, { MEMORY_HIDDEN_TOOLS: '' });
  assert.deepEqual(names(everything.advertised), all, 'an empty list should advertise everything');

  console.log(' - allowlist...');
  const readOnly = selectTools(ToolDefinitions, { MEMORY_TOOLS: 'list,search,get' });
  assert.deepEqual(names(readOnly.registered), ['get', 'list', 'search'], 'allowlist should drop the rest');
  assert.deepEqual(names(readOnly.advertised), ['get', 'list', 'search'], 'allowlist should be advertised in full');

  console.log(' - allowlist wins over hidden list...');
  const both = selectTools(ToolDefinitions, { MEMORY_TOOLS: 'list,get', MEMORY_HIDDEN_TOOLS: 'list' });
  assert.deepEqual(names(both.registered), ['get', 'list'], 'allowlist should define the registry');
  assert.deepEqual(names(both.advertised), ['get'], 'hidden list should still apply within it');

  console.log(' ✓ ToolSelection OK');
}

// ---------------------------------------------------------------------------
// Test: MemoryDatastore + Tools (uses makeRepo, no InstallerDatastore)
// ---------------------------------------------------------------------------

async function testDatastore() {
  console.log('--- MemoryDatastore + Tools ---');

  const repo = makeRepo();
  const context = { repo };
  const handlers = new Map(ToolDefinitions.map(t => [t.name, t.handler]));

  const add      = handlers.get('add');
  const get      = handlers.get('get');
  const list     = handlers.get('list');
  const search   = handlers.get('search');
  const update   = handlers.get('update');
  const del      = handlers.get('delete');
  const dreaming = handlers.get('dreaming');

  console.log(' - add...');
  const addRes = await add({ content: 'Coffee', topic: 'pref', importance: 4 }, context);
  assert.equal(addRes.success, true);
  const id = addRes.id;

  console.log(' - get...');
  assert.equal((await get({ id }, context)).memory.content, 'Coffee');

  console.log(' - list...');
  assert.equal((await list({ topic: 'pref' }, context)).memories.length, 1);

  console.log(' - search...');
  assert.equal((await search({ query: 'Coffee', limit: 5 }, context)).memories[0].id, id);

  console.log(' - update...');
  await update({ id, content: 'Espresso' }, context);
  assert.equal((await get({ id }, context)).memory.content, 'Espresso');

  console.log(' - update topic...');
  const updTopic = await update({ id, topic: 'prefs' }, context);
  assert.equal(updTopic.changed, true);
  assert.equal((await get({ id }, context)).memory.topic, 'prefs');
  assert.equal((await list({ topic: 'pref' }, context)).memories.length, 0);
  assert.equal((await list({ topic: 'prefs' }, context)).memories.length, 1);

  console.log(' - dreaming...');
  const dr = await dreaming({ limit: 10, offset: 0 }, context);
  assert.equal(dr.success, true);
  assert.ok(Array.isArray(dr.memories));

  console.log(' - delete...');
  await del({ id }, context);
  await assert.rejects(get({ id }, context));

  repo.close();
  console.log(' ✓ MemoryDatastore + Tools OK');
}

// ---------------------------------------------------------------------------
// Test: update with operations (replace_text)
// ---------------------------------------------------------------------------

async function testUpdateOperations() {
  console.log('--- update operations ---');

  const repo = makeRepo();
  const context = { repo };
  const handlers = new Map(ToolDefinitions.map(t => [t.name, t.handler]));
  const add    = handlers.get('add');
  const get    = handlers.get('get');
  const update = handlers.get('update');
  const del    = handlers.get('delete');

  const cases = [
    // success
    { name: 'find-based replace',           in: 'hallo welt', ops: [{ action: 'replace_text', find: 'welt', content: 'node' }], expect: 'hallo node' },
    // expected guard on find paths -> success when it matches
    { name: 'find with matching expected passes', in: 'hallo welt', ops: [{ action: 'replace_text', find: 'welt', content: 'node', expected: 'hallo' }], expect: 'hallo node' },
    // expected guard on find path -> must throw (was silently ignored before)
    { name: 'find with mismatching expected throws', in: 'hallo welt', ops: [{ action: 'replace_text', find: 'welt', content: 'node', expected: 'NOPE' }], throws: true },
    // expected guard on replace_all -> must throw (was silently ignored before)
    { name: 'replace_all with mismatching expected throws', in: 'a a a', ops: [{ action: 'replace_text', find: 'a', content: 'b', replace_all: true, expected: 'NOPE' }], throws: true },
    // replace_all
    { name: 'replace_all',                  in: 'a a a',      ops: [{ action: 'replace_text', find: 'a', content: 'b', replace_all: true }], expect: 'b b b' },
    // occurrence (0-based)
    { name: 'occurrence',                   in: 'x x x',      ops: [{ action: 'replace_text', find: 'x', content: 'y', occurrence: 1 }], expect: 'x y x' },
    // start/end range
    { name: 'start/end range',              in: 'abcdef',     ops: [{ action: 'replace_text', start: 1, end: 3, content: 'Z' }], expect: 'aZdef' },
    // expected guard -> must throw
    { name: 'expected guard mismatch',      in: 'abcdef',     ops: [{ action: 'replace_text', start: 1, end: 3, content: 'Z', expected: 'WRONG' }], throws: true },
    // invalid range -> must throw
    { name: 'invalid start/end range',      in: 'abcdef',     ops: [{ action: 'replace_text', start: 2, end: 99, content: 'Z' }], throws: true },
    // find missing -> must throw, NOT return success
    { name: 'missing find text throws',     in: 'hallo',      ops: [{ action: 'replace_text', find: 'not_there', content: 'x' }], throws: true },
    // op without locator -> must throw
    { name: 'operation without locator throws', in: 'hallo',  ops: [{ action: 'replace_text', content: 'x' }], throws: true },
    // content + operations together -> must throw
    { name: 'content and operations conflict', in: 'hallo',   ops: [{ action: 'replace_text', find: 'hallo', content: 'hi' }], conflictContent: 'other' }
  ];

  for (const c of cases) {
    const added = await add({ content: c.in, topic: 'ops-test' }, context);
    assert.equal(added.success, true, `setup failed for case "${c.name}"`);
    const cid = added.id;

    if (c.conflictContent) {
      await assert.rejects(update({ id: cid, content: c.conflictContent, operations: c.ops }, context));
      console.log(` ✓ ${c.name}`);
    } else if (c.throws) {
      await assert.rejects(update({ id: cid, operations: c.ops }, context));
      // content must stay untouched on failure
      assert.equal((await get({ id: cid }, context)).memory.content, c.in, `${c.name}: content changed despite error`);
      console.log(` ✓ ${c.name}`);
    } else {
      const res = await update({ id: cid, operations: c.ops }, context);
      assert.equal(res.success, true);
      assert.equal(res.changed, true);
      assert.equal((await get({ id: cid }, context)).memory.content, c.expect);
      console.log(` ✓ ${c.name}`);
    }

    await del({ id: cid }, context);
  }

  repo.close();
  console.log(' ✓ update operations OK');
}

// ---------------------------------------------------------------------------
// Run
// ---------------------------------------------------------------------------

async function run() {
  console.log('Starting tests...\n');
  testInstaller();
  testToolSelection();
  await testDatastore();
  await testUpdateOperations();
  console.log('\nAll tests passed!');
}

run().catch(err => { console.error(err); process.exit(1); });
