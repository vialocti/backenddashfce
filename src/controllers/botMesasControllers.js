import coneccionDB from '../database.js'

// Consultas para el bot de mesas de examen (SIU-Guaraní, esquema negocio).

// ---------------------------------------------------------------------------
// Propuestas habilitadas
// ---------------------------------------------------------------------------
const PROPUESTAS = { LA: 2, LE: 3, LNRG: 6, LLO: 7, CP: 8 };
const IDS_PERMITIDOS = Object.values(PROPUESTAS);

// Nombres y formas en que la gente nombra cada carrera (ya normalizados: minúsculas, sin tildes)
const ALIAS_PROPUESTAS = {
  2: { sigla: 'LA',   nombre: 'Licenciatura en Administración',      alias: ['administracion', 'administracion de empresas'] },
  3: { sigla: 'LE',   nombre: 'Licenciatura en Economía',            alias: ['economia'] },
  6: { sigla: 'LNRG', nombre: 'Licenciatura en Negocios Regionales', alias: ['negocios regionales', 'negocios'] },
  7: { sigla: 'LLO',  nombre: 'Licenciatura en Logística',           alias: ['logistica'] },
  8: { sigla: 'CP',   nombre: 'Contador Público',                    alias: ['contador publico', 'contador', 'contadores', 'contaduria', 'contaduria publica'] },
};

function normalizar(texto) {
  return String(texto)
    .toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '') // saca tildes
    .replace(/[.,;:¿?¡!()"']/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Saca prefijos tipo "licenciatura en", "lic.", "carrera de", "la carrera"
function sacarPrefijos(t) {
  return t
    .replace(/^(la |el )?(carrera )?(de |del )?/, '')
    .replace(/^(licenciatura|licenciado|lic)( en| de)? /, '')
    .trim();
}

// Acepta sigla ("LA"), id ("2") o nombre ("administracion", "Lic. en Administración", "contador").
// Devuelve el id, null si no vino nada, undefined si no se reconoce.
export function resolverPropuesta(valor) {
  if (valor === undefined || valor === null || valor === '') return null;
  const n = Number(valor);
  if (Number.isInteger(n)) return IDS_PERMITIDOS.includes(n) ? n : undefined;

  const t = normalizar(valor);
  const porSigla = PROPUESTAS[t.toUpperCase()];
  if (porSigla) return porSigla;

  const sinPrefijo = sacarPrefijos(t);
  for (const [id, p] of Object.entries(ALIAS_PROPUESTAS)) {
    const nombreNorm = sacarPrefijos(normalizar(p.nombre));
    if (sinPrefijo === nombreNorm || p.alias.includes(sinPrefijo)) return Number(id);
  }
  return undefined;
}

export function infoPropuesta(id) {
  const p = ALIAS_PROPUESTAS[id];
  return p ? { propuesta: id, sigla: p.sigla, nombre: p.nombre } : null;
}

// Fecha local del servidor (no UTC: a la noche toISOString ya daría el día siguiente)
const hoy = () => {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

// ---------------------------------------------------------------------------
// Consultas
// ---------------------------------------------------------------------------
const SQL_PROPUESTAS = `
  SELECT pr.propuesta, pr.codigo, pr.nombre, pr.nombre_abreviado
  FROM negocio.sga_propuestas pr
  WHERE pr.propuesta = ANY($1::int[])
  ORDER BY pr.propuesta`;

// Materia -> revisión -> plan (versión A/V) -> plan -> propuesta
const SQL_MATERIAS_BASE = `
  SELECT DISTINCT
    se.elemento,
    se.codigo,
    se.nombre             AS materia,
    sep.nombre            AS nombre_en_plan,
    sep.anio_de_cursada,
    pv.plan_version,
    pv.version,
    pv.estado             AS estado_version,
    sp.plan,
    sp.codigo             AS plan_codigo,
    pr.propuesta,
    pr.nombre_abreviado   AS propuesta_nombre
  FROM negocio.sga_elementos se
  JOIN negocio.sga_elementos_revision ser ON ser.elemento = se.elemento
  JOIN negocio.sga_elementos_plan sep     ON sep.elemento_revision = ser.elemento_revision
  JOIN negocio.sga_planes_versiones pv    ON pv.plan_version = sep.plan_version
  JOIN negocio.sga_planes sp              ON sp.plan = pv.plan
  JOIN negocio.sga_propuestas pr          ON pr.propuesta = sp.propuesta
  WHERE pv.estado IN ('A', 'V')
    AND pr.propuesta = ANY($1::int[])`;

// Búsqueda por nombre (ignora mayúsculas y tildes), en nombre del elemento y nombre en el plan
const SQL_BUSCAR_MATERIA = `${SQL_MATERIAS_BASE}
    AND (
      translate(lower(se.nombre),  'áéíóúüñ', 'aeiouun') LIKE '%' || translate(lower($2), 'áéíóúüñ', 'aeiouun') || '%'
      OR translate(lower(sep.nombre), 'áéíóúüñ', 'aeiouun') LIKE '%' || translate(lower($2), 'áéíóúüñ', 'aeiouun') || '%'
      OR lower(se.codigo) = lower($2)
    )
  ORDER BY materia, propuesta_nombre
  LIMIT 100`;

const SQL_MATERIAS_PROPUESTA = `${SQL_MATERIAS_BASE}
    AND ($2::int IS NULL OR sep.anio_de_cursada = $2::int)
  ORDER BY sep.anio_de_cursada NULLS LAST, materia`;

// Mesas abiertas de uno o varios elementos desde una fecha (próximas primero)
const SQL_MESAS_ELEMENTOS = `
  SELECT
    slm.fecha    AS fecha_mesa,
    sme.nombre   AS mesa_nombre,
    se.elemento,
    se.codigo    AS actividad_codigo,
    se.nombre    AS actividad_nombre
  FROM negocio.sga_llamados_mesa slm
  JOIN negocio.sga_mesas_examen sme ON sme.mesa_examen = slm.mesa_examen
  JOIN negocio.sga_elementos se     ON se.elemento = sme.elemento
  WHERE slm.estado = 'A'
    AND slm.fecha >= $2::date
    AND se.elemento = ANY($1::int[])
  ORDER BY slm.fecha ASC, se.nombre`;

// Mesas abiertas de todas las materias de una propuesta (planes A/V)
const SQL_MESAS_PROPUESTA = `
  SELECT
    slm.fecha    AS fecha_mesa,
    sme.nombre   AS mesa_nombre,
    se.elemento,
    se.codigo    AS actividad_codigo,
    se.nombre    AS actividad_nombre
  FROM negocio.sga_llamados_mesa slm
  JOIN negocio.sga_mesas_examen sme ON sme.mesa_examen = slm.mesa_examen
  JOIN negocio.sga_elementos se     ON se.elemento = sme.elemento
  WHERE slm.estado = 'A'
    AND slm.fecha >= $2::date
    AND EXISTS (
      SELECT 1
      FROM negocio.sga_elementos_revision ser
      JOIN negocio.sga_elementos_plan sep  ON sep.elemento_revision = ser.elemento_revision
      JOIN negocio.sga_planes_versiones pv ON pv.plan_version = sep.plan_version
      JOIN negocio.sga_planes sp           ON sp.plan = pv.plan
      WHERE ser.elemento = se.elemento
        AND pv.estado IN ('A', 'V')
        AND sp.propuesta = $1::int
    )
  ORDER BY slm.fecha ASC, se.nombre`;

// ---------------------------------------------------------------------------
// Funciones de datos
// ---------------------------------------------------------------------------
export async function listarPropuestas() {
  const { rows } = await coneccionDB.query(SQL_PROPUESTAS, [IDS_PERMITIDOS]);
  return rows;
}

export async function buscarMaterias(texto, propuestaId = null) {
  const propuestas = propuestaId ? [propuestaId] : IDS_PERMITIDOS;
  const { rows } = await coneccionDB.query(SQL_BUSCAR_MATERIA, [propuestas, texto]);
  return rows;
}

export async function materiasDePropuesta(propuestaId, anio = null) {
  const { rows } = await coneccionDB.query(SQL_MATERIAS_PROPUESTA, [[propuestaId], anio]);
  return rows;
}

export async function mesasDeElementos(elementos, desde = hoy()) {
  const { rows } = await coneccionDB.query(SQL_MESAS_ELEMENTOS, [elementos, desde]);
  return rows;
}

export async function mesasDePropuesta(propuestaId, desde = hoy()) {
  const { rows } = await coneccionDB.query(SQL_MESAS_PROPUESTA, [propuestaId, desde]);
  return rows;
}

// Agrupa coincidencias por elemento: la mesa depende del elemento, no de la propuesta.
// Una materia compartida entre carreras queda como UNA opción con varias propuestas.
export function agruparPorElemento(filas) {
  const mapa = new Map();
  for (const f of filas) {
    if (!mapa.has(f.elemento)) {
      mapa.set(f.elemento, {
        elemento: f.elemento,
        codigo: f.codigo,
        materia: f.materia,
        propuestas: [],
      });
    }
    const item = mapa.get(f.elemento);
    const yaEsta = item.propuestas.some(
      (p) => p.propuesta === f.propuesta && p.plan_version === f.plan_version
    );
    if (!yaEsta) {
      item.propuestas.push({
        propuesta: f.propuesta,
        propuesta_nombre: f.propuesta_nombre,
        plan: f.plan_codigo,
        plan_version: f.plan_version,
        version: f.version,
        nombre_en_plan: f.nombre_en_plan,
        anio_de_cursada: f.anio_de_cursada,
      });
    }
  }
  return [...mapa.values()];
}

// ---------------------------------------------------------------------------
// Validaciones comunes
// ---------------------------------------------------------------------------
function fechaValida(f) {
  return /^\d{4}-\d{2}-\d{2}$/.test(f) && !isNaN(Date.parse(f));
}

function leerDesde(req) {
  const desde = req.query.desde || hoy();
  return fechaValida(desde) ? desde : undefined;
}

const malPedido = (res, mensaje) => res.status(400).json({ estado: 'error', mensaje });

const errorServidor = (res, nombre, error) => {
  console.error(`${nombre}:`, error);
  res.status(500).json({ estado: 'error', mensaje: 'Error interno del servidor' });
};

// ---------------------------------------------------------------------------
// Handlers
// ---------------------------------------------------------------------------

// GET /propuestas
export const getPropuestas = async (req, res) => {
  try {
    res.json({ estado: 'ok', data: await listarPropuestas() });
  } catch (error) { errorServidor(res, 'getPropuestas', error); }
};

// GET /materias/buscar?q=contabilidad&propuesta=LA
export const getBuscarMaterias = async (req, res) => {
  try {
    const q = (req.query.q || '').trim();
    if (q.length < 3) return malPedido(res, 'Indicá al menos 3 caracteres');
    const propuesta = resolverPropuesta(req.query.propuesta);
    if (propuesta === undefined) return malPedido(res, 'Propuesta no válida');

    const opciones = agruparPorElemento(await buscarMaterias(q, propuesta));
    res.json({ estado: opciones.length ? 'ok' : 'sin_resultados', data: opciones });
  } catch (error) { errorServidor(res, 'getBuscarMaterias', error); }
};

// GET /propuestas/:propuesta/materias?anio=2
export const getMateriasPropuesta = async (req, res) => {
  try {
    const propuesta = resolverPropuesta(req.params.propuesta);
    if (!propuesta) return malPedido(res, 'Propuesta no válida');
    const anio = req.query.anio ? Number(req.query.anio) : null;
    if (anio !== null && !Number.isInteger(anio)) return malPedido(res, 'Año no válido');

    const data = await materiasDePropuesta(propuesta, anio);
    res.json({ estado: data.length ? 'ok' : 'sin_resultados', data });
  } catch (error) { errorServidor(res, 'getMateriasPropuesta', error); }
};

// GET /propuestas/:propuesta/mesas?desde=2026-11-01
export const getMesasPropuesta = async (req, res) => {
  try {
    const propuesta = resolverPropuesta(req.params.propuesta);
    if (!propuesta) return malPedido(res, 'Propuesta no válida');
    const desde = leerDesde(req);
    if (!desde) return malPedido(res, 'Fecha no válida (AAAA-MM-DD)');

    const data = await mesasDePropuesta(propuesta, desde);
    res.json({ estado: data.length ? 'ok' : 'sin_resultados', data });
  } catch (error) { errorServidor(res, 'getMesasPropuesta', error); }
};

// GET /materias/:elemento/mesas?desde=2026-11-01
export const getMesasMateria = async (req, res) => {
  try {
    const elemento = Number(req.params.elemento);
    if (!Number.isInteger(elemento)) return malPedido(res, 'Elemento no válido');
    const desde = leerDesde(req);
    if (!desde) return malPedido(res, 'Fecha no válida (AAAA-MM-DD)');

    const data = await mesasDeElementos([elemento], desde);
    res.json({ estado: data.length ? 'ok' : 'sin_resultados', data });
  } catch (error) { errorServidor(res, 'getMesasMateria', error); }
};

// GET /cuando-se-rinde?materia=contabilidad&propuesta=LA&desde=2026-11-01
// Respuestas:
//   { estado: 'ok', materia, mesas }                 -> una sola materia encontrada
//   { estado: 'ambiguo', opciones }                  -> varias materias distintas; el bot pregunta
//   { estado: 'propuesta', propuesta, mesas }        -> el texto era una carrera ("administracion" -> LA)
//   { estado: 'propuesta_o_materia', propuesta, opciones }
//        -> el texto es carrera Y nombre de materia; el bot pregunta
//           "¿Todas las mesas de Lic. en Administración o la materia X?"
//   { estado: 'sin_resultados' }
export const getCuandoSeRinde = async (req, res) => {
  try {
    const texto = (req.query.materia || '').trim();
    if (texto.length < 2) return malPedido(res, 'Indicá el nombre de la materia o la carrera');
    const propuesta = resolverPropuesta(req.query.propuesta);
    if (propuesta === undefined) return malPedido(res, 'Propuesta no válida');
    const desde = leerDesde(req);
    if (!desde) return malPedido(res, 'Fecha no válida (AAAA-MM-DD)');

    // ¿El texto en realidad nombra una carrera? (solo si no vino propuesta aparte)
    const propuestaEnTexto = propuesta ? null : resolverPropuesta(texto);
    const opciones = texto.length >= 3
      ? agruparPorElemento(await buscarMaterias(texto, propuesta))
      : [];

    if (propuestaEnTexto) {
      if (opciones.length === 0) {
        const mesas = await mesasDePropuesta(propuestaEnTexto, desde);
        return res.json({
          estado: mesas.length ? 'propuesta' : 'sin_mesas',
          propuesta: infoPropuesta(propuestaEnTexto),
          mesas,
        });
      }
      return res.json({
        estado: 'propuesta_o_materia',
        propuesta: infoPropuesta(propuestaEnTexto),
        opciones,
      });
    }

    if (opciones.length === 0) return res.json({ estado: 'sin_resultados' });
    if (opciones.length > 1) return res.json({ estado: 'ambiguo', opciones });

    const materia = opciones[0];
    const mesas = await mesasDeElementos([materia.elemento], desde);
    res.json({ estado: mesas.length ? 'ok' : 'sin_mesas', materia, mesas });
  } catch (error) { errorServidor(res, 'getCuandoSeRinde', error); }
};
