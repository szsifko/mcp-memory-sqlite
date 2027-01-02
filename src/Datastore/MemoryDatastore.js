import Database from 'better-sqlite3';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { SqliteNativeBinding } from './SqliteNativeBinding.js';

// ---------------------------------------------------------------------------

export class MemoryDatastore {
  constructor(dbPath) {
    if (dbPath !== ':memory:') {
      const dir = dirname(dbPath);
      if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
    }
    this.db = new Database(dbPath, SqliteNativeBinding.options());
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('foreign_keys = ON');
  }

  // --- Write ----------------------------------------------------------------

  add(d) {
    const sql = `
      INSERT INTO memories (topic, content, keywords, importance)
      VALUES (@topic, @content, @keywords, @importance)
    `;
    return this.db.prepare(sql).run(d);
  }

  update(d) {
    const sql = `
      UPDATE memories
      SET topic      = COALESCE(@topic,      topic),
          content    = COALESCE(@content,    content),
          keywords   = COALESCE(@keywords,   keywords),
          importance = COALESCE(@importance, importance),
          updated_at = STRFTIME('%Y-%m-%dT%H:%M:%SZ', 'now')
      WHERE id = @id
    `;
    return this.db.prepare(sql).run(d);
  }

  delete(id) {
    const sql = `
      DELETE FROM memories
      WHERE id = @id
    `;
    return this.db.prepare(sql).run({ id });
  }

  // --- Read -----------------------------------------------------------------

  getById(id) {
    const sql = `
      SELECT *
      FROM memories
      WHERE id = ?
    `;
    return this.db.prepare(sql).get(id);
  }

  countAll() {
    const sql = `
      SELECT COUNT(*) AS total
      FROM memories
    `;
    return this.db.prepare(sql).get().total;
  }

  listTopics() {
    const sql = `
      SELECT DISTINCT topic
      FROM memories
      ORDER BY topic
    `;
    return this.db.prepare(sql).all().map(r => r.topic);
  }

  list({ topic, min_importance, limit }) {
    // Build the filter instead of spelling out every combination: the two
    // optional criteria used to need four near-identical statements.
    const filters = [];
    const params = [];
    if (topic) {
      filters.push('topic = ?');
      params.push(topic);
    }
    if (min_importance) {
      filters.push('importance >= ?');
      params.push(min_importance);
    }

    const sql = `
      SELECT *
      FROM memories
      ${filters.length ? `WHERE ${filters.join(' AND ')}` : ''}
      ORDER BY importance DESC, updated_at DESC
      LIMIT ?
    `;
    return this.db.prepare(sql).all(...params, limit);
  }

  // --- Search ---------------------------------------------------------------

  search(q, limit) {
    const sql = `
      SELECT m.*
      FROM memories m
      JOIN memories_fts f ON f.rowid = m.id
      WHERE memories_fts MATCH ?
      ORDER BY rank
      LIMIT ?
    `;
    return this.db.prepare(sql).all(q, limit);
  }

  searchInTopic(q, topic) {
    const sql = `
      SELECT m.*
      FROM memories m
      JOIN memories_fts f ON f.rowid = m.id
      WHERE memories_fts MATCH ?
        AND m.topic = ?
      ORDER BY rank
      LIMIT 1
    `;
    return this.db.prepare(sql).get(q, topic);
  }

  // --- Dreaming -------------------------------------------------------------

  dreamingPage(limit, offset) {
    const sql = `
      SELECT *
      FROM memories
      ORDER BY topic ASC, id ASC
      LIMIT ? OFFSET ?
    `;
    return this.db.prepare(sql).all(limit, offset);
  }

  // --- Lifecycle ------------------------------------------------------------

  close() { this.db.close(); }
}
