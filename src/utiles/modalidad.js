// Modalidad de cursado de un alumno, según su plan de estudios.
// No hay un campo de modalidad en Guaraní: la versión a distancia se identifica por el plan.
// Al crear un nuevo plan a distancia, agregar su id (negocio.sga_planes.plan) acá.
export const PLANES_DISTANCIA = [
  24, // LLO25-EAD · Lic. en Logística a distancia
]

export const MODALIDADES = { T: 'Total', P: 'Presencial', D: 'A distancia' }
