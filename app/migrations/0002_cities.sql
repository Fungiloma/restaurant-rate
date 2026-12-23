-- Lista de ciudades para elegir (scripts/cities.ts). rows: JSON con las que empiezan por prefix.
CREATE TABLE cities (
  prefix TEXT PRIMARY KEY,
  rows TEXT NOT NULL
) WITHOUT ROWID;
