// Registro de las consultas por IA: cada pregunta queda guardada con el SQL generado.
// Sirve para repreguntar sin mandarle el SQL al navegador y, mas adelante, para
// reutilizar el SQL de preguntas ya resueltas sin volver a llamar al modelo.
import coneccionDB from '../../database.js'
import { SCHEMA } from './config.js'

const TABLA = `${SCHEMA}.consultas_ia`

let tablaLista = null

// Crea la tabla la primera vez (si el usuario de la base no puede, hay que correr sql/crear_consultas_ia.sql)
const asegurarTabla = () => {
  tablaLista ??= coneccionDB.query(`
    CREATE TABLE IF NOT EXISTS ${TABLA} (
      id                   bigserial PRIMARY KEY,
      creado               timestamptz NOT NULL DEFAULT now(),
      pregunta             text        NOT NULL,
      pregunta_normalizada text        NOT NULL,
      tipo                 varchar(20) NOT NULL,
      titulo               text,
      explicacion          text,
      sql                  text,
      parametros           jsonb,
      filas                integer,
      truncado             boolean,
      duracion_ms          integer,
      modelo               varchar(60)
    );
    CREATE INDEX IF NOT EXISTS consultas_ia_pregunta_normalizada_idx ON ${TABLA} (pregunta_normalizada);
  `).catch((e) => {
    tablaLista = null
    throw e
  })
  return tablaLista
}

// Minusculas, sin acentos ni signos y con espacios simples: dos preguntas iguales dan la misma clave
export const normalizarPregunta = (texto) =>
  texto
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()

/** Guarda un intercambio y devuelve su id (o null si no se pudo guardar). */
export async function guardarConsulta(c) {
  try {
    await asegurarTabla()
    const { rows } = await coneccionDB.query(
      `INSERT INTO ${TABLA}
         (pregunta, pregunta_normalizada, tipo, titulo, explicacion, sql, parametros, filas, truncado, duracion_ms, modelo)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       RETURNING id`,
      [
        c.pregunta,
        normalizarPregunta(c.pregunta),
        c.tipo,
        c.titulo ?? null,
        c.explicacion ?? null,
        c.sql || null,
        c.parametros ? JSON.stringify(c.parametros) : null,
        c.filas ?? null,
        c.truncado ?? null,
        c.duracionMs ?? null,
        c.modelo ?? null,
      ]
    )
    return String(rows[0].id)
  } catch (e) {
    console.error('consultasIA: no se pudo guardar la consulta ->', e.message)
    return null
  }
}

/** Consultas resueltas por id: Map(id -> { pregunta, sql, parametros }). */
export async function buscarConsultas(ids) {
  const validos = ids.filter((id) => /^\d{1,18}$/.test(String(id)))
  if (!validos.length) return new Map()
  try {
    await asegurarTabla()
    const { rows } = await coneccionDB.query(
      `SELECT id, pregunta, sql, parametros FROM ${TABLA}
        WHERE id = ANY($1::bigint[]) AND tipo = 'consulta' AND sql IS NOT NULL`,
      [validos]
    )
    return new Map(rows.map((r) => [String(r.id), r]))
  } catch (e) {
    console.error('consultasIA: no se pudo leer el registro ->', e.message)
    return new Map()
  }
}
