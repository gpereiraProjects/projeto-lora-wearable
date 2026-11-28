CREATE TABLE IF NOT EXISTS task (
  id text PRIMARY KEY,
  name text NOT NULL CHECK (name = btrim(name) AND char_length(name) BETWEEN 1 AND 100)
);

INSERT INTO task (id, name) VALUES
  ('height', 'Trabalho em altura'),
  ('ground', 'Instalação / manutenção ao nível do solo'),
  ('confined', 'Espaço confinado'),
  ('travel', 'Deslocação')
ON CONFLICT (id) DO NOTHING;

CREATE UNIQUE INDEX IF NOT EXISTS task_name_unique ON task (lower(name));
ALTER TABLE work_sessions ADD COLUMN IF NOT EXISTS task_id text REFERENCES task(id);

UPDATE work_sessions AS w
SET task_id = t.id
FROM task AS t
WHERE w.task_id IS NULL AND w.details->>'task' = t.id;

UPDATE work_sessions SET details = details - 'responsibleId' WHERE details ? 'responsibleId';
UPDATE guardian_state SET data = data - 'responsibles' WHERE data ? 'responsibles';
