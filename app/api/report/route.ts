const allowedEvents = ['No respetó la señal de pare', 'Pasó el semáforo en rojo', 'Giro contrario a la ruta indicada']

const SYSTEM_PROMPT =
  'Eres un instructor de conducción. Responde en español, con tono amable y práctico. Basándote únicamente en los datos, da un breve balance y hasta tres recomendaciones concretas. No inventes incidentes, no sugieras que esto es una evaluación oficial, y si no hay infracciones aclara que solo se evaluaron los eventos del simulador. Usa texto plano y párrafos breves.'

export async function POST(request: Request) {
  try {
    const body = await request.json()
    if (!body || !Array.isArray(body.events) || body.events.length > 100 || body.events.some((event: unknown) => typeof event !== 'string' || !allowedEvents.includes(event)) || typeof body.seconds !== 'number' || !Number.isFinite(body.seconds) || body.seconds < 0 || body.seconds > 86400) {
      return Response.json({ error: 'Datos de sesión inválidos.' }, { status: 400 })
    }

    const apiKey = process.env.DEEPSEEK_API_KEY
    if (!apiKey) {
      console.error('Falta la variable de entorno DEEPSEEK_API_KEY')
      return Response.json({ error: 'El servicio de IA no está configurado.' }, { status: 503 })
    }

    const response = await fetch('https://api.deepseek.com/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: process.env.DEEPSEEK_MODEL || 'deepseek-chat',
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          {
            role: 'user',
            content: JSON.stringify({ duracionSegundos: Math.round(body.seconds), eventosDetectadosPorReglas: body.events }),
          },
        ],
      }),
    })

    if (!response.ok) {
      console.error('Error de DeepSeek:', response.status, await response.text())
      throw new Error('DeepSeek request failed')
    }

    const data = await response.json()
    const text: string | undefined = data?.choices?.[0]?.message?.content
    if (!text) throw new Error('Respuesta vacía de DeepSeek')

    return Response.json({ text })
  } catch {
    return Response.json({ error: 'No fue posible generar las recomendaciones de IA. Inténtalo nuevamente.' }, { status: 503 })
  }
}
