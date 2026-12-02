// Resultados de cursada por comisión: un único cálculo para la pantalla "Resultado Actividad"
// (consulta en vivo) y para el proceso histórico que llena fce_per.dash_actividad_resultados.
//
// El cálculo base devuelve una fila por comisión × carrera (propuesta) del alumno:
// - la pantalla suma esas filas por comisión;
// - el proceso histórico las graba tal cual.
// Así el histórico es exactamente la suma de lo que muestra la pantalla.
//
// Criterios:
// - la sede se filtra por sc.ubicacion (no por el prefijo del nombre), así entran
//   también las comisiones que no siguen la convención M0/S0/GA/SM (p. ej. las "D" a distancia);
// - la materia se identifica por su elemento (no por el nombre);
// - se excluyen las filas de acta rectificadas;
// - estado de las actas por comisión: solo las comisiones "cerradas" se analizan / graban.
//
// E1 / E2 conservan el criterio anterior (pendiente de definición institucional):
//   ventana desde el fin del dictado hasta un año después; E2 = todos los finales aprobados
//   en la ventana; E1 = los aprobados en la primera fecha de la ventana con aprobados.
//   Se calculan por comisión y carrera, igual que hacía el proceso histórico.
import coneccionDB from '../../database.js'

const RECURSADO = new Set(['T', 'N', 'R'])

// Filtros comunes. $1 año, $2 sede, $3 período, $4 propuesta, $5 recursado
const FILTRO_COMISIONES = `
      sp.anio_academico = $1::int
  AND NOT sc.nombre LIKE 'V%'
  AND ($2::int = 0 OR sc.ubicacion = $2::int)
  AND ($3::int = 0 OR sp.periodo_generico = $3::int)
  AND ($5::text = 'T'
       OR ($5::text = 'N' AND UPPER(sc.nombre) NOT LIKE '%RECUR%')
       OR ($5::text = 'R' AND UPPER(sc.nombre) LIKE '%RECUR%'))`

// Con filtro de carrera, solo materias con inscriptos de esa carrera
const FILTRO_PROPUESTA_COMISION = `
  AND ($4::int = 0 OR EXISTS (
        SELECT 1 FROM negocio.sga_insc_cursada sic
        JOIN negocio.sga_alumnos al ON al.alumno = sic.alumno
        WHERE sic.comision = sc.comision AND al.propuesta = $4::int))`

const entero = (v, def = 0) => {
  const n = Number.parseInt(v, 10)
  return Number.isFinite(n) && n >= 0 ? n : def
}

/** Normaliza los filtros que llegan por query string. */
export const leerFiltros = (q = {}) => ({
  sede: entero(q.sede),
  periodo: entero(q.periodo),
  propuesta: entero(q.propuesta),
  recursado: RECURSADO.has(q.recursado) ? q.recursado : 'N',
})

const params = (anio, f) => [anio, f.sede, f.periodo, f.propuesta, f.recursado]

// cerrada: todas sus actas cerradas · parcial: alguna cerrada y alguna abierta
// abierta: ninguna cerrada · sin_acta: todavía no se generó el acta
const estadoActas = (r) => {
  if (!r.actas_cerradas && !r.actas_abiertas && !r.actas_otras) return 'sin_acta'
  if (!r.actas_cerradas) return 'abierta'
  return r.actas_abiertas || r.actas_otras ? 'parcial' : 'cerrada'
}

/** Materias (elementos) con comisiones que cumplen los filtros. */
export async function listarMaterias(anio, filtros) {
  const { rows } = await coneccionDB.query(
    `SELECT DISTINCT se.elemento, se.codigo, se.nombre
       FROM negocio.sga_comisiones sc
       JOIN negocio.sga_elementos se ON se.elemento = sc.elemento
       JOIN negocio.sga_periodos_lectivos spl ON spl.periodo_lectivo = sc.periodo_lectivo
       JOIN negocio.sga_periodos sp ON sp.periodo = spl.periodo
      WHERE ${FILTRO_COMISIONES} ${FILTRO_PROPUESTA_COMISION}
      ORDER BY se.nombre, se.codigo`,
    params(anio, filtros)
  )
  return rows
}

/**
 * Cálculo base: una fila por comisión × carrera del alumno.
 * elemento = 0 calcula todas las materias del año (proceso histórico).
 */
export async function calcularResultados(anio, filtros, elemento = 0) {
  const { rows } = await coneccionDB.query(
    `WITH comis AS (
        SELECT sc.comision, sc.nombre, sc.ubicacion, sp.nombre AS periodo,
               spl.fecha_fin_dictado, se.elemento, se.codigo, se.nombre AS actividad
          FROM negocio.sga_comisiones sc
          JOIN negocio.sga_elementos se ON se.elemento = sc.elemento
          JOIN negocio.sga_periodos_lectivos spl ON spl.periodo_lectivo = sc.periodo_lectivo
          JOIN negocio.sga_periodos sp ON sp.periodo = spl.periodo
         WHERE ($6::int = 0 OR sc.elemento = $6::int) AND ${FILTRO_COMISIONES}
     ),
     actas AS (
        SELECT c.comision, al.propuesta,
               COUNT(*) FILTER (WHERE sa.origen = 'P' AND sad.resultado = 'A') AS promocionado,
               COUNT(*) FILTER (WHERE sa.origen = 'R' AND sad.resultado = 'A') AS regular,
               COUNT(*) FILTER (WHERE sa.origen = 'R' AND sad.resultado = 'R') AS reprobado,
               COUNT(*) FILTER (WHERE sa.origen = 'R' AND sad.resultado = 'U') AS ausente
          FROM comis c
          JOIN negocio.sga_actas sa ON sa.comision = c.comision
          JOIN negocio.sga_actas_detalle sad ON sad.id_acta = sa.id_acta
          JOIN negocio.sga_alumnos al ON al.alumno = sad.alumno
         WHERE sa.tipo_acta = 'N' AND sa.estado = 'C' AND sa.origen IN ('P', 'R')
           AND sad.rectificado = 'N'
           AND ($4::int = 0 OR al.propuesta = $4::int)
         GROUP BY c.comision, al.propuesta
     ),
     estados AS (
        -- Estado de las actas de cursada/promoción de cada comisión (C = cerrada, A = abierta)
        SELECT c.comision,
               COUNT(*) FILTER (WHERE sa.estado = 'C')               AS actas_cerradas,
               COUNT(*) FILTER (WHERE sa.estado = 'A')               AS actas_abiertas,
               COUNT(*) FILTER (WHERE sa.estado NOT IN ('A', 'C'))   AS actas_otras
          FROM comis c
          JOIN negocio.sga_actas sa ON sa.comision = c.comision
         WHERE sa.tipo_acta = 'N' AND sa.origen IN ('P', 'R')
         GROUP BY c.comision
     ),
     inscriptos AS (
        SELECT DISTINCT c.comision, al.propuesta, sic.alumno
          FROM comis c
          JOIN negocio.sga_insc_cursada sic ON sic.comision = c.comision
          JOIN negocio.sga_alumnos al ON al.alumno = sic.alumno
         WHERE ($4::int = 0 OR al.propuesta = $4::int)
     ),
     finales AS (
        SELECT i.comision, i.propuesta, v.fecha
          FROM inscriptos i
          JOIN comis c ON c.comision = i.comision
          JOIN negocio.vw_hist_academica v ON v.alumno = i.alumno
         WHERE v.actividad_codigo = c.codigo AND v.origen = 'E' AND v.resultado = 'A'
           AND v.fecha > c.fecha_fin_dictado
           AND v.fecha <= c.fecha_fin_dictado + INTERVAL '1 year'
     ),
     examenes AS (
        SELECT f.comision, f.propuesta,
               COUNT(*) AS examendos,
               COUNT(*) FILTER (WHERE f.fecha = m.primera) AS examenuno
          FROM finales f
          JOIN (SELECT comision, propuesta, MIN(fecha) AS primera FROM finales GROUP BY comision, propuesta) m
            ON m.comision = f.comision AND m.propuesta = f.propuesta
         GROUP BY f.comision, f.propuesta
     ),
     cant_inscriptos AS (
        SELECT comision, propuesta, COUNT(*) AS inscriptos FROM inscriptos GROUP BY comision, propuesta
     ),
     claves AS (
        SELECT comision, propuesta FROM cant_inscriptos
        UNION
        SELECT comision, propuesta FROM actas
     )
     SELECT c.comision, c.nombre, c.ubicacion, c.periodo, c.elemento, c.codigo, c.actividad, k.propuesta,
            COALESCE(a.promocionado, 0)::int AS promocionado,
            COALESCE(a.regular, 0)::int      AS regular,
            COALESCE(a.reprobado, 0)::int    AS reprobado,
            COALESCE(a.ausente, 0)::int      AS ausente,
            COALESCE(e.examenuno, 0)::int    AS examenuno,
            COALESCE(e.examendos, 0)::int    AS examendos,
            COALESCE(ci.inscriptos, 0)::int  AS inscriptos,
            COALESCE(es.actas_cerradas, 0)::int AS actas_cerradas,
            COALESCE(es.actas_abiertas, 0)::int AS actas_abiertas,
            COALESCE(es.actas_otras, 0)::int    AS actas_otras
       FROM claves k
       JOIN comis c                 ON c.comision = k.comision
       LEFT JOIN actas a            ON a.comision = k.comision AND a.propuesta = k.propuesta
       LEFT JOIN cant_inscriptos ci ON ci.comision = k.comision AND ci.propuesta = k.propuesta
       LEFT JOIN examenes e         ON e.comision = k.comision AND e.propuesta = k.propuesta
       LEFT JOIN estados es         ON es.comision = k.comision
      ORDER BY c.ubicacion, c.actividad, c.nombre, k.propuesta`,
    [...params(anio, filtros), elemento]
  )
  // total = base de los porcentajes, igual que el cálculo anterior: regulares + libres + ausentes
  return rows.map((r) => ({ ...r, total: r.regular + r.reprobado + r.ausente, estado_actas: estadoActas(r) }))
}

const SUMABLES = ['promocionado', 'regular', 'reprobado', 'ausente', 'examenuno', 'examendos', 'inscriptos', 'total']

/** Pantalla: resultados de una materia, sumando las carreras de cada comisión. */
export async function resultadosPorComision(anio, elemento, filtros) {
  const filas = await calcularResultados(anio, filtros, elemento)
  const porComision = new Map()
  for (const f of filas) {
    const c = porComision.get(f.comision)
    if (!c) {
      const { propuesta, ...resto } = f
      porComision.set(f.comision, resto)
    } else {
      for (const k of SUMABLES) c[k] += f[k]
    }
  }
  return [...porComision.values()]
}

// ── Proceso histórico ────────────────────────────────────────────────────────
const redondear = (n, dec) => Number(n.toFixed(dec))
const relacion = (n, total) => (total > 0 ? redondear(n / total, 2) : 0)

// Mismos campos y redondeos que grababa el proceso anterior (cursadas + aprobadas ciclos + índices):
// aprobadase1/2 incluyen a los promocionados; los índices se calculan con las relaciones redondeadas.
const filaHistorica = (f, anio, recursado) => {
  const rr = relacion(f.regular, f.total)
  const rp = relacion(f.promocionado, f.total)
  const ae1 = f.examenuno + f.promocionado
  const ae2 = f.examendos + f.promocionado
  const re1 = relacion(ae1, f.total)
  const re2 = relacion(ae2, f.total)
  return [
    f.propuesta, f.comision, f.nombre, anio, String(f.ubicacion), f.actividad,
    f.total, f.regular, f.reprobado, f.ausente, f.promocionado,
    rr, rp, redondear(rr * 0.7 + rp * 0.3, 2), recursado, f.periodo, f.codigo,
    ae1, ae2, re1, re2, redondear(rr * 0.7 + re1 * 0.3, 3), redondear(rr * 0.7 + re2 * 0.3, 3),
  ]
}

/**
 * Recalcula y graba los resultados de un año y una sede en fce_per.dash_actividad_resultados.
 * Reemplaza lo grabado antes para ese año / sede / recursado (en una transacción: si algo
 * falla, queda lo anterior). Solo se graban las comisiones con todas sus actas cerradas.
 * `recursado` es el valor que se guarda en la tabla ('N' normal; 'R' o 'S' recursado).
 */
export async function grabarHistorico(anio, sede, recursado) {
  const filtro = recursado === 'N' ? 'N' : 'R'
  const filas = await calcularResultados(anio, { sede, periodo: 0, propuesta: 0, recursado: filtro })
  const cerradas = filas.filter((f) => f.estado_actas === 'cerrada')
  const omitidas = new Set(filas.filter((f) => f.estado_actas !== 'cerrada').map((f) => f.comision))

  const cliente = await coneccionDB.connect()
  try {
    await cliente.query('BEGIN')
    await cliente.query(
      `DELETE FROM fce_per.dash_actividad_resultados
        WHERE anio_academico = $1 AND CAST(sede AS integer) = $2 AND recursado = $3`,
      [anio, sede, recursado]
    )
    for (const f of cerradas) {
      await cliente.query(
        `INSERT INTO fce_per.dash_actividad_resultados
           (propuesta, comision, nombre, anio_academico, sede, actividad_nombre,
            total_inscriptos, regulares, reprobados, ausentes, promocionados,
            relacion_regular, relacion_promocion, indice_cursada, recursado, periodo, codmat,
            aprobadase1, aprobadase2, relacion_e1, relacion_e2, indice_e1, indice_e2)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23)`,
        filaHistorica(f, anio, recursado)
      )
    }
    await cliente.query('COMMIT')
  } catch (e) {
    await cliente.query('ROLLBACK').catch(() => {})
    throw e
  } finally {
    cliente.release()
  }

  return {
    filas: cerradas.length,
    comisiones: new Set(cerradas.map((f) => f.comision)).size,
    comisiones_omitidas: omitidas.size,
  }
}
