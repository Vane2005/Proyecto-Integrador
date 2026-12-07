import { generateText } from 'ai'

const allowedEvents = ['No respetó la señal de pare', 'Pasó el semáforo en rojo', 'Giro contrario a la ruta indicada']

export async function POST(request: Request) {
  try {
    const body = await request.json()
    if (!body || !Array.isArray(body.events) || body.events.length > 100 || body.events.some((event: unknown) => typeof event !== 'string' || !allowedEvents.includes(event)) || typeof body.seconds !== 'number' || !Number.isFinite(body.seconds) || body.seconds < 0 || body.seconds > 86400) {
      return Response.json({ error: 'Datos de sesión inválidos.' }, { status: 400 })
    }
    const { text } = await generateText({
      model: 'openai/gpt-5.4-mini',
      instructions: 'Eres un instructor de conducción. Responde en español, con tono amable y práctico. Basándote únicamente en los datos, da un breve balance y hasta tres recomendaciones concretas. No inventes incidentes, no sugieras que esto es una evaluación oficial, y si no hay infracciones aclara que solo se evaluaron los eventos del simulador. Usa texto plano y párrafos breves.',
      prompt: JSON.stringify({ duracionSegundos: Math.round(body.seconds), eventosDetectadosPorReglas: body.events }),
    })
    return Response.json({ text })
  } catch {
    return Response.json({ error: 'No fue posible generar las recomendaciones de IA. Inténtalo nuevamente.' }, { status: 503 })
  }
}
