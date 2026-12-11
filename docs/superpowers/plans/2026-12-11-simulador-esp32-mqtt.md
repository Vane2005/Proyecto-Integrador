# Simulador ESP32-S3 + MQTT Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** 6 botones del ESP32-S3 manejan el simulador web por MQTT (Railway), con el nuevo modelo de marchas, faltas nuevas y reporte de IA.

**Architecture:** Firmware PlatformIO publica `{"action":X}` por serie y MQTT/TCP. El navegador se suscribe por WSS con mqtt.js. El reducer del simulador pasa a `drive.ts` (lógica pura, probada con `node --test`).

**Tech Stack:** PlatformIO + Arduino + PubSubClient; Next.js 16 + React 19 + pnpm + mqtt.js; Mosquitto 2.1.4 en Railway.

**Spec:** `docs/superpowers/specs/2026-12-11-simulador-esp32-mqtt-design.md`

## Global Constraints

- Comandos exactos: `IZQUIERDA` (GPIO14), `DERECHA` (13), `ENCENDER` (12), `FRENAR` (11), `SUBIR` (10), `BAJAR` (9). `ACELERAR` no existe.
- Topic `simulador/esp32-01/comando`, estado `simulador/esp32-01/estado` (`online`/`offline`, retenido).
- Velocidad por marcha: 10, 20, 30, 45, 60 km/h; +1 km/h por tick, −2 km/h por tick; tick = 100 ms.
- Ningún secreto en git (`mqtt-esp32/include/secrets.h`, `.env.local`).

## Review Focus

- Ráfaga de pulsaciones o JSON basura por serie/MQTT → se ignora sin romper (test de `parseCommand`).
- FRENAR justo después de ENCENDER (velocidad 0) → apaga el motor (test).
- Choque contra el borde → el carro no queda atrapado: puede girar con el motor encendido (test).
- Broker caído → la web sigue funcionando con teclado/USB (el hook no lanza).
- ESP32 sin WiFi → el serie sigue enviando comandos (loop no bloqueante).

---

### Task 1: Lógica de conducción (`components/simulator/drive.ts`)

**Produces:** `Command`, `COMMANDS`, `EventName`, `EVENT_NAMES`, `GEAR_SPEEDS`, `State`, `Action`, `initial`, `reducer(state, action)`, `parseCommand(raw: string): Command | null`.

- [ ] Test `drive.test.ts`: encender → avanza en 1ª hasta 10; subir a 3ª → llega a 30 gradual; frenar → 0 y sigue en 0; frenar detenido → motor apagado; parar antes del PARE no genera falta; no parar sí; marcha ≥3 en zona de PARE → falta una vez; borde → choque y velocidad 0; giro con motor encendido a 0 km/h permitido; `parseCommand` acepta JSON y texto, rechaza basura.
- [ ] Implementar, `pnpm test` en verde.
- [ ] `simulator.tsx` usa `drive.ts`; teclado ↑=ENCENDER; botones y modal actualizados; telemetría muestra motor. `/api/report` usa `EVENT_NAMES`.
- [ ] `pnpm build` en verde. Commit.

### Task 2: MQTT en la web

- [ ] `pnpm add mqtt`; `lib/use-mqtt-commands.ts` → `{ connected, deviceOnline }`, usa `parseCommand`.
- [ ] Indicador en la barra superior. `.env.local` con las 4 variables.
- [ ] `scripts/mqtt-smoke.mjs` (`pnpm test:mqtt`): publica por TCP y verifica que llega por WSS.
- [ ] Smoke en verde, build en verde. Commit.

### Task 3: Firmware (`mqtt-esp32/`)

- [ ] `platformio.ini`: env S3 + env `native` para tests.
- [ ] `lib/botones/botones.h`: `Antirrebote` (pura, sin Arduino) y `payloadComando(cmd)`; tests Unity en `test/test_botones/`.
- [ ] `src/main.cpp`: WiFi/MQTT no bloqueante, LWT, serie + MQTT. `include/secrets.example.h`; `secrets.h` ignorado.
- [ ] `pio test -e native` y `pio run -e esp32-s3-devkitc-1` en verde. Commit.

### Task 4: Railway

- [ ] Dominio del servicio web; variables `NEXT_PUBLIC_MQTT_*` con referencias al servicio Mosquitto.
- [ ] Push de la rama / merge a `main` (con permiso del usuario) → deploy; verificar logs y que la web carga.

### Task 5: Punta a punta (con el usuario y el hardware)

- [ ] Flashear, ver `online` en el broker, cada botón mueve el carro, provocar faltas, reporte IA.
