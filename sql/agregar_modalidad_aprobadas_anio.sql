-- Modalidad en fce_per.dash_aprobadas_anio (ingresantes por cantidad de aprobadas en su año de ingreso).
--   P = presencial, D = a distancia (sale del plan del alumno: src/utiles/modalidad.js).
-- Se graba una fila por modalidad; el total no se graba, se calcula al leer sumando P + D.
-- Los registros existentes quedan como T (total sin separar) hasta que se reprocese su año:
-- al reprocesar se reemplazan por las filas P / D.
ALTER TABLE fce_per.dash_aprobadas_anio ADD COLUMN IF NOT EXISTS modalidad char(1) NOT NULL DEFAULT 'T';

-- Si existía una clave única por (anio, sede, propuesta), se reemplaza por una que incluye la modalidad.
DO $$
DECLARE c record;
BEGIN
  FOR c IN
    SELECT con.conname
      FROM pg_constraint con
      JOIN pg_class rel ON rel.oid = con.conrelid
      JOIN pg_namespace ns ON ns.oid = rel.relnamespace
     WHERE ns.nspname = 'fce_per' AND rel.relname = 'dash_aprobadas_anio'
       AND con.contype IN ('u', 'p')
       AND NOT EXISTS (
         SELECT 1 FROM pg_attribute a
          WHERE a.attrelid = rel.oid AND a.attnum = ANY(con.conkey) AND a.attname = 'modalidad')
       AND (SELECT array_agg(a.attname::text ORDER BY a.attname)
              FROM pg_attribute a WHERE a.attrelid = rel.oid AND a.attnum = ANY(con.conkey))
           = ARRAY['anio', 'propuesta', 'sede']
  LOOP
    EXECUTE format('ALTER TABLE fce_per.dash_aprobadas_anio DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS dash_aprobadas_anio_anio_sede_prop_modalidad_uk
    ON fce_per.dash_aprobadas_anio (anio, sede, propuesta, modalidad);
