# Simulador de conducción con ESP32-S3 + MQTT: requerimientos y plan por fases

Fecha: 2026-12-11. Base: `docs/requerimientos-simulador-conduccion.md` y `docs/Integracion.md`. Este documento manda cuando hay conflicto con ellos.

## 1. Intención

Demo y sustentación del proyecto integrador: una maqueta con 6 botones (ESP32-S3) maneja un carro en el simulador web por WiFi/MQTT. El simulador detecta las faltas con reglas y, al terminar, DeepSeek da recomendaciones. El modo USB (Web Serial) queda como respaldo si el WiFi falla.

**Éxito:** en la demo, cada botón físico mueve el carro en la web desplegada en Railway, con menos de ~300 ms de retraso percibido, y la sesión termina con un reporte de IA que menciona las faltas cometidas.

**No-objetivos:** ACL o usuarios MQTT separados, TLS en el ESP32, más de 6 botones, pulsación larga, varios ESP32 a la vez, persistencia de sesiones, tests de UI.

**Anti-objetivos:** que el ESP32 decida las faltas; que una credencial real (WiFi, MQTT, DeepSeek) termine en git; que el modo USB deje de funcionar.

## 2. Estado actual (verificado)

| Pieza | Estado |
|---|---|
| Hardware | Montado (según el usuario). GPIO 9–14 a GND, pull-up interno |
| Broker | Railway, proyecto `ESP32-PI2`, servicio `Mosquitto Broker` (plantilla `Lima-e-Silva/mosquitto_railway_template`, mosquitto 2.1.4). Desplegado y escuchando en 1883 (MQTT) y 9001 (WebSockets). Usuario/clave en variables `MOSQUITTO_USERNAME` / `MOSQUITTO_PASSWORD` |
| TCP para el ESP32 | `tokaido.proxy.rlwy.net:42885` → 1883 |
| WS para el navegador | `wss://mosquitto-broker-production-8a3efad4.up.railway.app` (443 → 9001). Mosquitto ignora la ruta, así que `/mqtt` (default de mqtt.js) funciona |
| Servicio web | Railway `Proyecto-Integrador`, desde `Vane2005/Proyecto-Integrador@main`. Solo tiene `DEEPSEEK_API_KEY`. **No tiene dominio público** ni variables MQTT |
| Simulador | `components/simulator/simulator.tsx`: reducer con `ACELERAR` (+8 km/h), `FRENAR` (−12), giros, marchas que no afectan la velocidad. Entradas: teclado, botones en pantalla, Web Serial (texto o JSON por línea) |
| Reporte IA | `app/api/report/route.ts` valida contra una lista fija de 3 faltas |
| Gestor de paquetes | pnpm (no npm) |

## 3. Decisiones

- Placa ESP32-S3 DevKitC-1, firmware con **PlatformIO** (framework Arduino) en la carpeta `firmware/` del mismo repo.
- Pines y comandos (izquierda a derecha en la maqueta):

| Botón | GPIO | Comando |
|---|---|---|
| Izquierda | 14 | `IZQUIERDA` |
| Derecha | 13 | `DERECHA` |
| Encender | 12 | `ENCENDER` |
| Frenar / apagar | 11 | `FRENAR` |
| Subir marcha | 10 | `SUBIR` |
| Bajar marcha | 9 | `BAJAR` |

- `ACELERAR` desaparece del todo (firmware, hook, simulador, modal de ayuda).
- **Botón 4 = `FRENAR`**: frena hasta detener el carro; con el carro detenido y el motor encendido, la siguiente pulsación apaga el motor. Sin pulsación larga.
- 5 marchas con los botones subir/bajar. Cada marcha fija una velocidad objetivo.
- Contrato MQTT: topic `simulador/esp32-01/comando`, payload `{"action":"<COMANDO>"}`, QoS 0, sin retener. Estado: `simulador/esp32-01/estado` = `online`/`offline` retenido (LWT).
- El mismo JSON sale por el puerto serie, así el modo USB funciona con el mismo firmware.
- Un solo usuario MQTT para el ESP32 y la web (aceptado: es académico; las `NEXT_PUBLIC_*` son públicas).

## 4. Requerimientos

### 4.1 Firmware (RF-FW)

1. RF-FW-1 Lee los 6 botones con `INPUT_PULLUP`, antirrebote por software de 30 ms; un comando por pulsación (flanco HIGH→LOW), mantener no repite.
2. RF-FW-2 Cada comando sale por `Serial` (115200, una línea JSON) y por MQTT si hay conexión.
3. RF-FW-3 WiFi y MQTT se reconectan **sin bloquear** la lectura de botones (reintento cada 3 s). Sin conexión, el modo USB sigue funcionando.
4. RF-FW-4 Conexión MQTT con LWT `offline` retenido; al conectar publica `online` retenido.
5. RF-FW-5 Credenciales en `firmware/include/secrets.h` (en `.gitignore`); en git solo `secrets.example.h`.
6. RF-FW-6 Los mensajes de depuración por serie no deben parecer comandos válidos (el simulador ya ignora todo lo que no sea uno de los 6).

### 4.2 Simulador (RF-SIM)

Estado nuevo: `engine: boolean` y `braking: boolean`, además de `speed` y `gear`.

| Comando | Efecto |
|---|---|
| `ENCENDER` | Motor apagado → lo enciende en 1ª y el carro empieza a avanzar. Motor encendido y frenando/detenido → suelta el freno y vuelve a avanzar |
| `FRENAR` | En movimiento → `braking = true`, desacelera hasta 0 y se queda detenido. Detenido con motor encendido → apaga el motor |
| `SUBIR` / `BAJAR` | Cambia la marcha (1–5); con motor apagado no hace nada |
| `IZQUIERDA` / `DERECHA` | Gira 90° (igual que hoy, solo en movimiento) |

- Velocidad objetivo por marcha: 1ª 10, 2ª 20, 3ª 30, 4ª 45, 5ª 60 km/h (propuesta, ajustable).
- En cada tick (100 ms) la velocidad se acerca al objetivo: +1 km/h por tick al acelerar (10 km/h/s), −2 por tick al bajar de marcha o frenar (20 km/h/s). Valores a calibrar en la prueba.
- Detenerse en la zona previa a un PARE (`isApproachingStop`) marca ese PARE como respetado. Esto pasa al tick, porque ahora la velocidad llega a 0 de forma gradual.

Faltas (`EventName`), cada una registrada una vez por control o cruce:

| Falta | Regla |
|---|---|
| No respetó la señal de pare | Ya existe: cruzó la línea sin haberse detenido antes |
| Pasó el semáforo en rojo | Ya existe |
| Giro contrario a la ruta indicada | Ya existe |
| Marcha demasiado alta al acercarse a un PARE | Nueva: dentro de la zona de aproximación con marcha ≥ 3 |
| Giró con una marcha demasiado alta | Nueva: giro en la intersección con marcha ≥ 3 |
| Chocó contra el borde de la vía | Nueva: llegó al límite del mapa (el clamp de 2/98) en movimiento → el carro se detiene |

- Teclado: ↑ = `ENCENDER`, ↓ = `FRENAR`, ←/→ giros, +/− marchas. Botones en pantalla y modal de protocolo actualizados.
- Telemetría muestra el estado del motor (encendido/apagado) y el de MQTT (conectado/desconectado, y si el ESP32 está online según el topic de estado).
- La lógica del reducer pasa a un archivo `.ts` sin JSX para poder probarla con `node --test` (no hay framework de tests en el repo; no se añade ninguno).

### 4.3 Web + MQTT (RF-WEB)

1. RF-WEB-1 `pnpm add mqtt`. Hook `lib/use-mqtt-commands.ts` (el de `Integracion.md`, con `ENCENDER` en lugar de `ACELERAR`) que también se suscribe a `simulador/<id>/estado`.
2. RF-WEB-2 Variables: `NEXT_PUBLIC_MQTT_URL`, `NEXT_PUBLIC_MQTT_USER`, `NEXT_PUBLIC_MQTT_PASS`, `NEXT_PUBLIC_MQTT_DEVICE`. Sin `NEXT_PUBLIC_MQTT_URL`, el hook no hace nada (la web sigue funcionando).
3. RF-WEB-3 Los comandos MQTT pasan por la misma función `command` que el teclado y el USB.
4. RF-WEB-4 `/api/report`: `allowedEvents` incluye las 3 faltas nuevas. `DEEPSEEK_API_KEY` sigue siendo solo del servidor.

### 4.4 Infraestructura (RF-INF)

1. RF-INF-1 Generar dominio público para el servicio web en Railway.
2. RF-INF-2 Cargar las 4 `NEXT_PUBLIC_MQTT_*` en el servicio web **antes** del build y redesplegar.
3. RF-INF-3 El deploy sale de `main` del repo `Vane2005/Proyecto-Integrador`: lo que se mergea a `main` se publica.

### 4.5 No funcionales

- Latencia botón→pantalla por MQTT < ~300 ms con buena red; se mide en la fase 6.
- Ningún secreto en git: `.env*` y `firmware/include/secrets.h` ignorados (el `.gitignore` actual ya ignora `.env` y `.env*.local`).

## 5. Enfoques considerados

- **Elegido: MQTT directo navegador↔broker (WebSockets), con USB de respaldo.** Es lo que ya describen los documentos, el broker ya lo soporta y no requiere un backend nuevo.
- Puente en el servidor Next.js (API route con SSE que se suscribe por TCP): oculta las credenciales, pero añade un proceso de larga vida y más latencia. No vale la pena para una demo.
- Solo USB (Web Serial): no requiere red, pero no cumple con el "por WiFi" del proyecto. Queda como respaldo.

## 6. Plan por fases

Cada fase termina con una verificación; no se avanza sin ella.

### Fase 0: Preparación
- Rama de trabajo (`feat/esp32-mqtt`), commit de `docs/` y del `.gitignore` nuevo.
- Agregar `firmware/include/secrets.h` al `.gitignore`.
- ✅ `git status` limpio y `pnpm build` en verde antes de tocar nada.

### Fase 1: Broker (verificación)
- Probar por TCP con `mosquitto_sub`/`mosquitto_pub` contra `tokaido.proxy.rlwy.net:42885`.
- Probar por WebSocket desde Node con `mqtt` contra `wss://mosquitto-broker-production-8a3efad4.up.railway.app/mqtt`.
- ✅ Un mensaje publicado por TCP llega al suscriptor WS, y al revés.

### Fase 2: Firmware (PlatformIO)
- `firmware/platformio.ini`: `board = esp32-s3-devkitc-1`, `framework = arduino`, `lib_deps = knolleary/PubSubClient`, `monitor_speed = 115200`. Si se programa por el puerto USB nativo: `build_flags = -DARDUINO_USB_MODE=1 -DARDUINO_USB_CDC_ON_BOOT=1`; si es por el puerto UART, sin esos flags. El puerto del monitor serie debe ser el mismo que use el modo USB del simulador.
- `firmware/src/main.cpp` con la tabla de botones de la sección 3 y el código de `Integracion.md` corregido (WiFi no bloqueante en el `loop`).
- Pasos: (a) solo serie: cada botón imprime su JSON; (b) WiFi + MQTT: `mosquitto_sub -t 'simulador/#'` muestra los comandos y el estado `online`; al desconectar el ESP32 aparece `offline`.
- ✅ Los 6 botones aparecen en el monitor serie y en el suscriptor MQTT, una vez por pulsación.

### Fase 3: Modelo de conducción en el simulador
- Extraer el reducer a `components/simulator/drive.ts` e implementar la sección 4.2.
- Test `components/simulator/drive.test.ts` con `node --test`, que cubra: encender → avanza en 1ª; subir de marcha → la velocidad sube gradualmente; frenar → llega a 0; frenar detenido → apaga el motor; detenerse antes del PARE no genera falta; no detenerse sí la genera; marcha ≥ 3 cerca del PARE genera falta.
- Actualizar el teclado, los botones en pantalla, el modal de protocolo y `allowedEvents` en `/api/report`.
- ✅ Tests en verde, `pnpm build` en verde, se completa un recorrido manejando con el teclado.

### Fase 4: Integración MQTT en la web
- `pnpm add mqtt`, crear `lib/use-mqtt-commands.ts`, llamarlo en el simulador y agregar el indicador de conexión y de ESP32 online.
- `.env.local` con las 4 variables.
- ✅ `pnpm dev` + `mosquitto_pub '{"action":"ENCENDER"}'` → el carro arranca. Después, con los botones físicos.

### Fase 5: Despliegue en Railway
- Generar dominio del servicio web, cargar las variables MQTT, merge a `main` y redespliegue.
- ✅ La web pública conecta al broker (indicador verde) y responde a los botones físicos.

### Fase 6: Prueba de punta a punta y demo
- Con el hotspot del celular: recorrido completo, provocar cada falta, terminar y pedir el reporte de IA.
- Probar el respaldo: cortar el WiFi y seguir con el modo USB.
- Calibrar el antirrebote y las aceleraciones si hace falta.
- ✅ La checklist de la sección 9 de `docs/requerimientos-simulador-conduccion.md` completa.

## 7. Lo que queda a criterio del implementador

Nombres internos, estilos del indicador de conexión, el valor exacto de las aceleraciones y velocidades por marcha (dentro de lo propuesto), y la forma del test.

## 8. Riesgos

| Riesgo | Mitigación |
|---|---|
| Red de la universidad bloquea el puerto 42885 o tiene portal cautivo | Hotspot del celular; respaldo USB |
| Puerto USB equivocado (nativo vs UART) → el monitor serie no muestra nada | Fijar los `build_flags` según el puerto que se use (fase 2) |
| `NEXT_PUBLIC_*` cargadas después del build | Redesplegar tras cargarlas (fase 5) |
| Credenciales MQTT visibles en el JS público | Aceptado; no reutilizar esa contraseña |
| El frenado gradual cambia cómo se detecta el "se detuvo en el PARE" | Cubierto por los tests de la fase 3 |
