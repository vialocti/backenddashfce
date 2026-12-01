-- Registro de las consultas personalizadas (pregunta en lenguaje natural -> SQL generado por IA).
-- El backend la crea solo la primera vez (src/services/consultasIA/registro.js); este script es
-- para crearla a mano si el usuario de la aplicacion no tiene permiso de CREATE en el schema.
-- El esquema es el de SCHEMA_RENDIMIENTO (por defecto fce_per).

CREATE TABLE IF NOT EXISTS fce_per.consultas_ia (
    id                   bigserial PRIMARY KEY,
    creado               timestamptz NOT NULL DEFAULT now(),
    pregunta             text        NOT NULL,
    pregunta_normalizada text        NOT NULL,   -- minusculas, sin acentos ni signos: clave para reutilizar respuestas
    tipo                 varchar(20) NOT NULL,   -- consulta | aclaracion | fuera_de_alcance | error
    titulo               text,
    explicacion          text,
    sql                  text,                   -- SQL validado (o el ultimo intento fallido si tipo = error)
    parametros           jsonb,                  -- [{ etiqueta, valor }] en el orden de $1, $2, ...
    filas                integer,
    truncado             boolean,
    duracion_ms          integer,
    modelo               varchar(60)
);

CREATE INDEX IF NOT EXISTS consultas_ia_pregunta_normalizada_idx
    ON fce_per.consultas_ia (pregunta_normalizada);
