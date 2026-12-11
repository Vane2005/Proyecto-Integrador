// Prueba de humo del broker: publica por TCP (como el ESP32) y espera el mensaje por WSS (como el navegador).
// Uso: pnpm test:mqtt   (lee .env.local: NEXT_PUBLIC_MQTT_URL/USER/PASS/DEVICE y MQTT_TCP_URL)
import mqtt from 'mqtt'

const { NEXT_PUBLIC_MQTT_URL: wsUrl, NEXT_PUBLIC_MQTT_USER: username, NEXT_PUBLIC_MQTT_PASS: password, MQTT_TCP_URL: tcpUrl } = process.env
const device = process.env.NEXT_PUBLIC_MQTT_DEVICE || 'esp32-01'
if (!wsUrl || !tcpUrl) { console.error('Faltan NEXT_PUBLIC_MQTT_URL o MQTT_TCP_URL en .env.local'); process.exit(2) }

const topic = `simulador/${device}/comando`
const payload = JSON.stringify({ action: 'ENCENDER', smoke: Date.now() })
const options = { username, password, connectTimeout: 10000, reconnectPeriod: 0 }
const fail = message => { console.error('FALLO:', message); process.exit(1) }
const timer = setTimeout(() => fail('no llegó el mensaje en 15 s'), 15000)

const ws = mqtt.connect(wsUrl, options)
ws.on('error', error => fail(`WSS: ${error.message}`))
ws.on('connect', () => {
  console.log('WSS conectado:', wsUrl)
  ws.subscribe(topic, () => {
    const sentAt = Date.now()
    const tcp = mqtt.connect(tcpUrl, options)
    tcp.on('error', error => fail(`TCP: ${error.message}`))
    tcp.on('connect', () => { console.log('TCP conectado:', tcpUrl); tcp.publish(topic, payload, () => tcp.end()) })
    ws.on('message', (_topic, message) => {
      if (message.toString() !== payload) return
      clearTimeout(timer)
      console.log(`OK: TCP → WSS en ${Date.now() - sentAt} ms (incluye conexión TCP)`)
      ws.end(true, () => process.exit(0))
    })
  })
})
