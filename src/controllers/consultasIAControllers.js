import { MAX_PARAMETROS, MAX_PREGUNTA } from '../services/consultasIA/config.js'
import { reejecutar, responderPregunta } from '../services/consultasIA/consultasIA.service.js'
import { buscarConsultas } from '../services/consultasIA/registro.js'

// POST /datosanalisis/consultas-ia  { pregunta, historial?: [id, ...] }
// El historial son ids de consultas guardadas: el SQL se toma del registro, nunca del cliente.
export const consultarIA = async (req, res) => {
  const { pregunta, historial } = req.body || {}

  if (typeof pregunta !== 'string' || !pregunta.trim()) {
    return res.status(400).json({ error: 'Falta la pregunta.' })
  }
  if (pregunta.length > MAX_PREGUNTA) {
    return res.status(400).json({ error: `La pregunta no puede superar los ${MAX_PREGUNTA} caracteres.` })
  }

  // Solo los ultimos intercambios, para poder repreguntar ("ahora por sede")
  const ids = (Array.isArray(historial) ? historial : []).map(String).slice(-4)

  try {
    const guardadas = await buscarConsultas(ids)
    const previos = ids.filter((id) => guardadas.has(id)).map((id) => guardadas.get(id))
    res.json(await responderPregunta(pregunta.trim(), previos))
  } catch (error) {
    console.error('consultarIA:', error)
    res.status(500).json({ error: 'No se pudo procesar la consulta.' })
  }
}

// POST /datosanalisis/consultas-ia/ejecutar  { id, parametros: [valor, ...] }
export const reejecutarConsultaIA = async (req, res) => {
  const { id, parametros } = req.body || {}

  if (!/^\d{1,18}$/.test(String(id ?? '')) || !Array.isArray(parametros) || parametros.length > MAX_PARAMETROS) {
    return res.status(400).json({ error: 'Pedido incompleto.' })
  }

  try {
    res.json(await reejecutar(id, parametros))
  } catch (error) {
    console.error('reejecutarConsultaIA:', error)
    res.status(500).json({ error: 'No se pudo ejecutar la consulta.' })
  }
}
