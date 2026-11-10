import { Router } from 'express'
import {
  getPropuestas,
  getBuscarMaterias,
  getMateriasPropuesta,
  getMesasPropuesta,
  getMesasMateria,
  getCuandoSeRinde,
} from '../controllers/botMesasControllers.js'

const router = Router()

router.get('/propuestas', getPropuestas)
router.get('/propuestas/:propuesta/materias', getMateriasPropuesta) // ?anio=2
router.get('/propuestas/:propuesta/mesas', getMesasPropuesta)       // ?desde=AAAA-MM-DD
router.get('/materias/buscar', getBuscarMaterias)                   // ?q=contabilidad&propuesta=LA
router.get('/materias/:elemento/mesas', getMesasMateria)            // ?desde=AAAA-MM-DD
router.get('/cuando-se-rinde', getCuandoSeRinde)                    // ?materia=...&propuesta=...&desde=...

export default router
