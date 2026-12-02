-- Agrega a fce_per.dash_aprobadas_anio la cantidad de ingresantes con 10 o más materias aprobadas
-- en su año de ingreso. Antes el histórico guardaba solo hasta ap_nueve y esos alumnos se perdían.
-- El backend la crea solo al grabar; este script es para hacerlo a mano si no tiene permisos.
-- Después hay que volver a correr el proceso histórico de los años ya grabados.
ALTER TABLE fce_per.dash_aprobadas_anio ADD COLUMN IF NOT EXISTS ap_diez integer NOT NULL DEFAULT 0;
