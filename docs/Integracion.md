# Integración IoT: ESP32 (6 botones) + MQTT en Railway + Simulador web

Guía paso a paso para controlar el simulador de conducción con los 6 botones del ESP32 a través de MQTT.

## Cómo funciona el simulador (importante)

El simulador **ya acepta 6 comandos**: `ACELERAR`, `FRENAR`, `IZQUIERDA`, `DERECHA`, `SUBIR` (subir marcha) y `BAJAR` (bajar marcha). Hoy los recibe por teclado, por los botones en pantalla y por **USB (Web Serial)**.

Las infracciones (pare, semáforo en rojo, giro equivocado) **no las envía el ESP32**: las detecta el propio simulador con sus reglas a partir de lo que hace el conductor. El ESP32 solo envía comandos de conducción.

Esta guía agrega una **cuarta vía de entrada: MQTT por WiFi**. Los modos existentes siguen funcionando.

## Arquitectura

```
ESP32 + 6 botones ──MQTT──► Mosquitto (Railway) ──wss──► Web (navegador) ──► simulador
                                                                  │
                                                                  └─► /api/report ──► DeepSeek ──► recomendaciones
```

## Contrato de mensajes

| Dato | Valor |
|---|---|
| Topic | `simulador/<id-dispositivo>/comando` (ejemplo: `simulador/esp32-01/comando`) |
| Payload | JSON: `{"action":"ACELERAR"}` |
| Valores válidos de `action` | `ACELERAR`, `FRENAR`, `IZQUIERDA`, `DERECHA`, `SUBIR`, `BAJAR` |

Es el mismo formato que ya lee el modo USB del simulador, así el firmware puede usar ambos con el mismo mensaje.

---

## Paso 1. Desplegar Mosquitto en Railway

1. Abre tu proyecto en Railway y haz clic en **+ New → Template**.
2. Busca **Eclipse Mosquitto** y despliega una plantilla que incluya autenticación por contraseña, TCP proxy, WebSockets y volumen.
3. Espera a que el deploy quede en verde.

## Paso 2. Revisar usuario, contraseña y puntos de acceso

1. Entra al servicio de Mosquitto → pestaña **Variables**. Anota el usuario y la contraseña (según la plantilla se llaman `MQTT_USERNAME` / `MQTT_PASSWORD`, o `MQTT_USER` / `MQTT_PASS`). No los subas nunca a GitHub.
2. En **Settings → Networking** busca:
   - **TCP Proxy** (dominio y puerto públicos, apuntando al puerto interno `1883`): lo usará el ESP32.
   - **Dominio público HTTPS**: lo usará el navegador con `wss://<dominio>/mqtt` (puerto 443).
3. Si no existe el TCP Proxy, créalo con puerto de aplicación `1883`.

> **Seguridad:** el TCP Proxy es TCP crudo, sin cifrado. La contraseña viaja en texto claro entre el ESP32 y el broker. Es aceptable para un proyecto académico, pero no uses ahí una contraseña que repitas en otros sitios.

## Paso 3. Probar el broker desde tu computadora

Instala los clientes de Mosquitto (`sudo apt install mosquitto-clients`, `brew install mosquitto`, o desde mosquitto.org en Windows).

Terminal 1 (suscriptor):

```bash
mosquitto_sub -h <HOST_TCP_PROXY> -p <PUERTO_TCP_PROXY> -u <USUARIO> -P '<CONTRASEÑA>' -t 'simulador/#' -v
```

Terminal 2 (publicador):

```bash
mosquitto_pub -h <HOST_TCP_PROXY> -p <PUERTO_TCP_PROXY> -u <USUARIO> -P '<CONTRASEÑA>' \
  -t 'simulador/esp32-01/comando' -m '{"action":"ACELERAR"}'
```

Si el mensaje aparece en la Terminal 1, el broker funciona. **No sigas al ESP32 hasta que esto funcione.**

## Paso 4. Programar el ESP32

### Librerías (Arduino IDE)

- Soporte de placas ESP32 (Boards Manager → `esp32` de Espressif).
- Librería **PubSubClient** (de Nick O'Leary).

### Cableado

Cada botón entre un pin GPIO y **GND**. Se usa la resistencia pull-up interna, así que no necesitas resistencias externas. Los pines elegidos evitan los pines de arranque del ESP32 (como el GPIO 12).

| Botón | GPIO | Comando |
|---|---|---|
| Acelerar | 13 | `ACELERAR` |
| Frenar | 14 | `FRENAR` |
| Izquierda | 27 | `IZQUIERDA` |
| Derecha | 26 | `DERECHA` |
| Subir marcha | 25 | `SUBIR` |
| Bajar marcha | 33 | `BAJAR` |

### Código

El firmware envía cada comando **por MQTT y también por el puerto serie (USB)**, así que el modo USB del simulador sigue funcionando con el mismo código.

```cpp
#include <WiFi.h>
#include <PubSubClient.h>

// ---- Configuración (cámbiala) ----
const char* WIFI_SSID = "TU_WIFI";
const char* WIFI_PASS = "TU_CLAVE_WIFI";

const char* MQTT_HOST = "HOST_TCP_PROXY";   // ej: xxxx.proxy.rlwy.net
const int   MQTT_PORT = 12345;              // puerto del TCP Proxy
const char* MQTT_USER = "USUARIO";
const char* MQTT_PASS = "CONTRASEÑA";

const char* DEVICE_ID = "esp32-01";
// -----------------------------------

struct Boton {
  int pin;
  const char* comando;
  bool estadoAnterior;
  unsigned long ultimoCambio;
};

Boton botones[] = {
  {13, "ACELERAR",  HIGH, 0},
  {14, "FRENAR",    HIGH, 0},
  {27, "IZQUIERDA", HIGH, 0},
  {26, "DERECHA",   HIGH, 0},
  {25, "SUBIR",     HIGH, 0},
  {33, "BAJAR",     HIGH, 0},
};
const int NUM_BOTONES = sizeof(botones) / sizeof(botones[0]);
const unsigned long ANTIRREBOTE_MS = 30;

WiFiClient wifiClient;
PubSubClient mqtt(wifiClient);
String topicComando;
String topicEstado;

void conectarWifi() {
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  Serial.print("Conectando a WiFi");
  while (WiFi.status() != WL_CONNECTED) {
    delay(500);
    Serial.print(".");
  }
  Serial.println();
  Serial.println("WiFi OK: " + WiFi.localIP().toString());
}

bool conectarMqtt() {
  Serial.print("Conectando a MQTT... ");
  // Last Will: si el ESP32 se cae, el broker publica "offline"
  if (mqtt.connect(DEVICE_ID, MQTT_USER, MQTT_PASS,
                   topicEstado.c_str(), 0, true, "offline")) {
    Serial.println("OK");
    mqtt.publish(topicEstado.c_str(), "online", true);
    return true;
  }
  Serial.printf("falló (rc=%d)\n", mqtt.state());
  return false;
}

void enviarComando(const char* comando) {
  String payload = String("{\"action\":\"") + comando + "\"}";
  // 1) USB (Web Serial): una línea JSON por pulsación
  Serial.println(payload);
  // 2) MQTT (si hay conexión)
  if (mqtt.connected()) mqtt.publish(topicComando.c_str(), payload.c_str());
}

void setup() {
  Serial.begin(115200);
  for (int i = 0; i < NUM_BOTONES; i++) pinMode(botones[i].pin, INPUT_PULLUP);

  topicComando = String("simulador/") + DEVICE_ID + "/comando";
  topicEstado  = String("simulador/") + DEVICE_ID + "/estado";

  conectarWifi();
  mqtt.setServer(MQTT_HOST, MQTT_PORT);
}

unsigned long ultimoIntentoMqtt = 0;

void loop() {
  if (WiFi.status() != WL_CONNECTED) conectarWifi();

  // Reconexión MQTT sin bloquear los botones
  if (!mqtt.connected() && millis() - ultimoIntentoMqtt > 3000) {
    ultimoIntentoMqtt = millis();
    conectarMqtt();
  }
  mqtt.loop();

  unsigned long ahora = millis();
  for (int i = 0; i < NUM_BOTONES; i++) {
    bool estado = digitalRead(botones[i].pin);
    if (estado != botones[i].estadoAnterior && ahora - botones[i].ultimoCambio > ANTIRREBOTE_MS) {
      botones[i].ultimoCambio = ahora;
      botones[i].estadoAnterior = estado;
      if (estado == LOW) enviarComando(botones[i].comando);  // LOW = presionado
    }
  }
}
```

### Notas

- Los mensajes de depuración (`Conectando a WiFi...`) también salen por el puerto serie. El simulador los ignora porque solo acepta los 6 comandos válidos.
- `PubSubClient` publica con **QoS 0** (sin confirmación). Para un botón sobre WiFi es suficiente. Si necesitas QoS 1, usa `ArduinoMqttClient` o `esp-mqtt`.
- Cada pulsación envía un solo comando. Mantener presionado no repite (igual que el teclado del simulador, que ignora las teclas repetidas).
- El topic `simulador/<id>/estado` (retenido) indica si el ESP32 está en línea.

## Paso 5. Conectar la web (Next.js)

### 5.1 Instalar el cliente MQTT

```bash
npm install mqtt
```

Haz commit de `package.json` y `package-lock.json`.

### 5.2 Variables de entorno

En `.env.local` (local) y en las **Variables** del servicio web en Railway:

```
NEXT_PUBLIC_MQTT_URL=wss://<dominio-publico-de-mosquitto>/mqtt
NEXT_PUBLIC_MQTT_USER=<usuario>
NEXT_PUBLIC_MQTT_PASS=<contraseña>
NEXT_PUBLIC_MQTT_DEVICE=esp32-01
```

> **Importante:**
> - Las variables `NEXT_PUBLIC_*` se incrustan en el código al compilar y son **visibles para cualquiera** que abra la web. En Railway deben existir **antes** del build; si las agregas después, redespliega.
> - Cualquiera con esas credenciales podría publicar comandos falsos. Para un proyecto académico es aceptable. Para hacerlo bien, crea un usuario aparte con permisos (ACL) limitados a ese topic.

### 5.3 Hook para recibir comandos

Crea `lib/use-mqtt-commands.ts`:

```ts
'use client'

import { useEffect, useRef, useState } from 'react'
import mqtt from 'mqtt'

const VALID = ['ACELERAR', 'FRENAR', 'IZQUIERDA', 'DERECHA', 'SUBIR', 'BAJAR'] as const
export type MqttCommand = (typeof VALID)[number]

export function useMqttCommands(onCommand: (command: MqttCommand) => void) {
  const callbackRef = useRef(onCommand)
  callbackRef.current = onCommand
  const [connected, setConnected] = useState(false)

  useEffect(() => {
    const url = process.env.NEXT_PUBLIC_MQTT_URL
    if (!url) return

    const device = process.env.NEXT_PUBLIC_MQTT_DEVICE || '+'
    const topic = `simulador/${device}/comando`

    const client = mqtt.connect(url, {
      username: process.env.NEXT_PUBLIC_MQTT_USER,
      password: process.env.NEXT_PUBLIC_MQTT_PASS,
      reconnectPeriod: 3000,
    })

    client.on('connect', () => {
      setConnected(true)
      client.subscribe(topic)
    })
    client.on('close', () => setConnected(false))

    client.on('message', (_topic, payload) => {
      const raw = payload.toString().trim()
      let value = raw.toUpperCase()
      try {
        const parsed = JSON.parse(raw)
        if (typeof parsed.action === 'string') value = parsed.action.toUpperCase()
      } catch {
        // También se acepta texto plano
      }
      if ((VALID as readonly string[]).includes(value)) callbackRef.current(value as MqttCommand)
    })

    return () => {
      client.end()
    }
  }, [])

  return connected
}
```

### 5.4 Usarlo en el simulador

En `components/simulator/simulator.tsx`:

1. Agrega el import junto a los demás:

```ts
import { useMqttCommands } from '@/lib/use-mqtt-commands'
```

2. Justo debajo de la línea `const command = useCallback(...)`, agrega:

```ts
const mqttConnected = useMqttCommands(command)
```

Con eso cada mensaje MQTT válido llama a la misma función `command` que usan el teclado y el USB. `mqttConnected` queda disponible por si quieres mostrar un indicador de conexión en la interfaz.

## Paso 6. Probar todo de punta a punta

1. Inicia la web (`npm run dev`) y pulsa para iniciar el recorrido en el simulador.
2. Prueba primero **sin el ESP32**, publicando desde la computadora:
   ```bash
   mosquitto_pub -h <HOST> -p <PUERTO> -u <USUARIO> -P '<CONTRASEÑA>' \
     -t 'simulador/esp32-01/comando' -m '{"action":"ACELERAR"}'
   ```
   La velocidad debe subir 8 km/h.
3. Presiona un botón del ESP32 y verifica en el Monitor Serie que sale el JSON.
4. Conduce hasta provocar una infracción (por ejemplo, pasar un semáforo en rojo) y comprueba que aparece en "Eventos de conducción".
5. Termina la sesión y pide las recomendaciones de IA.

## Solución de problemas

| Síntoma | Qué revisar |
|---|---|
| `rc=-2` en el ESP32 | No llega al host o puerto. Revisa el TCP Proxy y que el WiFi tenga internet. |
| `rc=4` o `rc=5` | Usuario o contraseña incorrectos. |
| El broker responde en la PC pero no en el ESP32 | Algunas redes (universidad, empresa) bloquean puertos no estándar. Prueba con el hotspot del celular. |
| La web no conecta | Usa `wss://` (no `ws://`) y la ruta `/mqtt`. Revisa la consola del navegador. |
| Funciona en local pero no en Railway | Las `NEXT_PUBLIC_*` deben existir antes del build. Redespliega tras agregarlas. |
| El simulador no reacciona | Los comandos solo se aplican con el recorrido **en curso** (no en pausa ni antes de iniciar). Revisa también que el topic y `NEXT_PUBLIC_MQTT_DEVICE` coincidan con el `DEVICE_ID` del firmware. |
| Hay retraso entre el botón y la pantalla | El mensaje viaja a través de Railway. Puede sumar algo de latencia frente al modo USB, que es directo. |

## Seguridad: resumen

- Nunca subas contraseñas ni API keys a GitHub. Usa variables de entorno.
- El TCP Proxy de Railway no cifra: no reutilices esa contraseña.
- Las variables `NEXT_PUBLIC_*` son públicas.
- `DEEPSEEK_API_KEY` no lleva el prefijo `NEXT_PUBLIC_`; solo la lee el servidor.