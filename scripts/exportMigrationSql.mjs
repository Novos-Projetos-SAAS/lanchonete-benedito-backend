import knex from 'knex';
import { BASELINE_MIGRATIONS } from '../src/database/migrationGuard.js';
const db = knex({ client: 'pg' });
try {
  // This is the actual Knex PostgreSQL compiler. No SQL is executed.
  let statements = [];
  const record = (builder) => {
    const queries = builder.toSQL();
    for (const q of Array.isArray(queries) ? queries : [queries]) {
      if (q.bindings?.length) throw new Error('Unexpected bindings: ' + q.sql);
      statements.push(q.sql);
    }
  };
  const compiler = {
    fn: db.fn,
    get schema() {
      const schema = db.schema;
      return new Proxy(schema, {
        get(target, key) {
          if (key === 'then') return (resolve, reject) => {
            try { record(target); resolve(); } catch (e) { reject(e); }
          };
          const value = target[key];
          if (typeof value !== 'function') return value;
          return (...args) => {
            const result = value.apply(target, args);
            return result === target ? this : result;
          };
        },
      });
    },
    raw(...args) { record(db.raw(...args)); return Promise.resolve(); },
  };
  // Proxy schema methods return a fresh proxy for chained awaiting.
  Object.defineProperty(compiler, 'schema', { get() {
    const target = db.schema;
    const proxy = new Proxy(target, {
      get(t, key) {
        if (key === 'then') return (resolve, reject) => {
          try { record(t); resolve(); } catch (e) { reject(e); }
        };
        const v = t[key];
        return typeof v === 'function' ? (...args) => {
          const result = v.apply(t, args);
          return result === t ? proxy : result;
        } : v;
      },
    });
    return proxy;
  } });
  const metadata = [];
  statements = metadata;
  await compiler.schema.createTable('knex_migrations', (t) => {
    t.increments('id'); t.string('name'); t.integer('batch'); t.timestamp('migration_time');
  });
  await compiler.schema.createTable('knex_migrations_lock', (t) => {
    t.increments('index').primary(); t.integer('is_locked');
  });
  metadata.push('INSERT INTO "knex_migrations_lock" ("is_locked") VALUES (0)');
  console.log('MIGRATION_SQL ' + JSON.stringify({ name: 'metadata', statements: metadata }));
  for (const name of BASELINE_MIGRATIONS) {
    statements = [];
    const migration = await import('../src/database/migrations/' + name);
    await migration.up(compiler);
    if (!statements.length) throw new Error('Empty migration: ' + name);
    console.log('MIGRATION_SQL ' + JSON.stringify({name, statements}));
  }
  console.log('MIGRATION_EXPORT_COMPLETE ' + BASELINE_MIGRATIONS.length);
} finally { await db.destroy(); }
