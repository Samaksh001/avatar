const insertStatement = /^\s*(?:WITH\b[\s\S]*?\b)?INSERT\b/i;
const NAMED_PARAM = /^[@:$]([A-Za-z_][A-Za-z0-9_]*)/;

function materialize(cursor) {
  return { rows: cursor.toArray(), rowsWritten: Number(cursor.rowsWritten || 0) };
}

function isPlainBindingsObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value) && !ArrayBuffer.isView(value);
}

function toPositional(sql, bindings) {
  let inString = false;
  let out = '';
  const values = [];
  let i = 0;
  while (i < sql.length) {
    const char = sql[i];
    if (char === "'") { inString = !inString; out += char; i += 1; continue; }
    if (!inString && (char === '@' || char === ':' || char === '$')) {
      const match = NAMED_PARAM.exec(sql.slice(i));
      if (match) {
        const name = match[1];
        if (!(name in bindings)) throw new Error(`Missing named SQL parameter "${match[0]}"`);
        values.push(bindings[name]);
        out += '?';
        i += match[0].length;
        continue;
      }
    }
    out += char;
    i += 1;
  }
  return { sql: out, values };
}

export function createDoSqliteCompat(storage) {
  const executeCursor = (sql, params) => {
    if (params.length === 1 && isPlainBindingsObject(params[0])) {
      const { sql: positionalSql, values } = toPositional(sql, params[0]);
      return storage.sql.exec(positionalSql, ...values);
    }
    return storage.sql.exec(sql, ...params);
  };
  const execute = (sql, params) => materialize(executeCursor(sql, params));

  return {
    exec(sql) {
      return execute(sql, []).rows;
    },
    prepare(sql) {
      return {
        all(...params) { return execute(sql, params).rows; },
        get(...params) { return executeCursor(sql, params).next().value; },
        iterate(...params) { return executeCursor(sql, params); },
        run(...params) {
          execute(sql, params);
          let lastInsertRowid = undefined;
          if (insertStatement.test(sql)) {
            lastInsertRowid = storage.sql.exec('SELECT last_insert_rowid() AS id').toArray()[0]?.id;
          }
          const changes = Number(storage.sql.exec('SELECT changes() AS c').toArray()[0]?.c || 0);
          return { changes, lastInsertRowid };
        },
      };
    },
    transaction(fn) {
      const run = (...args) => storage.transactionSync(() => fn(...args));
      run.deferred = run;
      run.immediate = run;
      run.exclusive = run;
      return run;
    },
  };
}
