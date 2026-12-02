import { leerFiltros, listarMaterias, resultadosPorComision } from '../services/resultadosComision/resultadosComision.service.js'

const anioValido = (v) => /^\d{4}$/.test(String(v ?? ''))

// GET /resultados-comision/materias/:anio?sede=&periodo=&propuesta=&recursado=
export const getMateriasResultados = async (req, res) => {
  const { anio } = req.params
  if (!anioValido(anio)) return res.status(400).json({ error: 'Año inválido.' })
  try {
    res.json(await listarMaterias(Number(anio), leerFiltros(req.query)))
  } catch (error) {
    console.error('getMateriasResultados:', error.message)
    res.status(500).json({ error: 'No se pudieron traer las materias.' })
  }
}

// GET /resultados-comision/:anio/:elemento?sede=&periodo=&propuesta=&recursado=
export const getResultadosComision = async (req, res) => {
  const { anio, elemento } = req.params
  if (!anioValido(anio) || !/^\d+$/.test(String(elemento ?? ''))) {
    return res.status(400).json({ error: 'Parámetros inválidos.' })
  }
  try {
    res.json(await resultadosPorComision(Number(anio), Number(elemento), leerFiltros(req.query)))
  } catch (error) {
    console.error('getResultadosComision:', error.message)
    res.status(500).json({ error: 'No se pudieron calcular los resultados.' })
  }
}
