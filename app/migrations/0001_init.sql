CREATE TABLE users (
  id TEXT PRIMARY KEY,
  google_sub TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL,
  name TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
CREATE INDEX sessions_user ON sessions(user_id);

-- El grupo público es el ranking de referencia; sus miembros son los fundadores.
CREATE TABLE groups (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  is_public INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  deleted_at INTEGER
);
CREATE UNIQUE INDEX one_public_group ON groups(is_public) WHERE is_public = 1;

CREATE TABLE memberships (
  group_id TEXT NOT NULL REFERENCES groups(id),
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('owner', 'member')),
  created_at INTEGER NOT NULL,
  PRIMARY KEY (group_id, user_id)
);
CREATE INDEX memberships_user ON memberships(user_id);

-- Comensales: existen sin cuenta y se pueden vincular a una más adelante.
CREATE TABLE people (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL REFERENCES groups(id),
  name TEXT NOT NULL,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL,
  deleted_at INTEGER
);
CREATE INDEX people_group ON people(group_id);
CREATE UNIQUE INDEX people_user ON people(group_id, user_id) WHERE user_id IS NOT NULL;

CREATE TABLE invites (
  token_hash TEXT PRIMARY KEY,
  group_id TEXT NOT NULL REFERENCES groups(id),
  role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'member')),
  person_id TEXT REFERENCES people(id), -- si existe, la invitación es personal y de un solo uso
  expires_at INTEGER NOT NULL,
  used_at INTEGER
);

-- data: comensales, platos, ajustes, precio y nota, validados por shared/types.ts.
CREATE TABLE visits (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL REFERENCES groups(id),
  restaurant TEXT NOT NULL,
  category TEXT NOT NULL,
  city TEXT NOT NULL,
  country TEXT NOT NULL,
  visited_at INTEGER NOT NULL,
  score REAL,
  data TEXT NOT NULL CHECK (json_valid(data)),
  version INTEGER NOT NULL DEFAULT 1,
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
);
CREATE INDEX visits_group ON visits(group_id, visited_at);

CREATE TABLE visit_history (
  visit_id TEXT NOT NULL REFERENCES visits(id),
  version INTEGER NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('import', 'create', 'update', 'delete', 'restore')),
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  snapshot TEXT NOT NULL,
  at INTEGER NOT NULL,
  PRIMARY KEY (visit_id, version)
);
