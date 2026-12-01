import OpenAI from "openai";
import dotenv from 'dotenv'
dotenv.config()

const openai = new OpenAI({
    apiKey: process.env.OPENAI_API_KEY, // Usa variables de entorno para seguridad
});

// Modelo por defecto para todas las llamadas (gpt-4o, gpt-4o-mini, gpt-4.1 y
// gpt-4.1-mini se retiran de la API el 14/01/2027). Se puede cambiar por .env.
export const MODELO_IA = process.env.OPENAI_MODEL || 'gpt-6-luna'

// gpt-6-luna es un modelo de razonamiento: los tokens de razonamiento se cobran
// como salida, por eso se usa el esfuerzo minimo. No acepta `temperature`.
export const ESFUERZO_IA = process.env.OPENAI_REASONING_EFFORT || 'low'

export default openai
