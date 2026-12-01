// Coordinates are scoped to the exact DDL snapshot and SQL dialect. Store only
// a fingerprint and numeric table indexes so SQL, names and paths stay in memory.
export function diagramKey(sql, dialect = 'postgresql') {
  let hash = 2166136261;
  for (let index = 0; index < sql.length; index++) {
    hash = Math.imul(hash ^ sql.charCodeAt(index), 16777619);
  }
  return `${dialect}:${sql.length}:${(hash >>> 0).toString(36)}`;
}

export function readSaved(key) {
  try {
    return JSON.parse(localStorage.getItem(key));
  } catch {
    return null;
  }
}

export function writeSaved(key, value) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // The viewer also works when storage is blocked or full.
  }
}
