-- Visitas que la v3 borró antes de copiarla. Solo se conoce su identificador: sirve para que «Importar copia» no las devuelva.
-- `scripts/import-legacy.ts` la crea igual si falta.
CREATE TABLE IF NOT EXISTS deleted_visits (
  group_id TEXT NOT NULL REFERENCES groups(id),
  id TEXT NOT NULL,
  PRIMARY KEY (group_id, id)
) WITHOUT ROWID;
