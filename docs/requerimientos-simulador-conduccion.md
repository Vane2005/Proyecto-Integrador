# Simulador de conducción con IA: requerimientos y plan de trabajo

## 1. Resumen del proyecto

Maqueta con un ESP32-S3 y 6 botones montados en una placa perforada. Los botones representan las acciones de un carro. El ESP32 envía cada acción por WiFi (MQTT) a la web, donde un simulador anima lo que hace el vehículo y registra la conducción. Al terminar, una IA analiza los datos, detecta faltas y da recomendaciones.

```
ESP32-S3 + 6 botones ──MQTT──► Mosquitto (Railway) ──wss──► Web (navegador) ──► simulador
                                                                   │
                                                                   └─► /api/report ──► DeepSeek ──► recomendaciones
```

Las infracciones (pare, semáforo en rojo, choques, giro equivocado) no las envía el ESP32. Las detecta el simulador con sus reglas a partir de lo que hace el conductor. El ESP32 solo envía comandos.

## 2. Decisiones tomadas y pendientes

Tomadas:
- Placa: ESP32-S3 (DevKitC-1 o equivalente).
- Solo placa perforada universal y 6 botones. Sin resistencias externas: se usa el pull-up interno.
- Orden de los botones, de izquierda a derecha: Izquierda, Derecha, Encender, Apagar, Subir marcha, Bajar marcha.
- Encender: el carro arranca y avanza solo. La velocidad depende de la marcha.
- Apagar/frenar: frena o apaga el motor.

Pendientes (confirmar con el equipo):
- [ ] El botón 4 ¿solo apaga o también frena? Hoy envía `FRENAR`. Si solo apaga, renombrar a `APAGAR` en firmware, hook y simulador.
- [ ] Si frena y apaga: ¿apagar es la segunda pulsación con el carro detenido, o una pulsación larga? La pulsación larga exige cambiar el firmware para medir la duración.
- [ ] ¿5 marchas con un botón por cada una? Hoy son 2 botones (subir y bajar). Con 5 marchas serían 9 botones en total.

## 3. Materiales

### Imprescindibles

| # | Componente | Cant. | Especificación |
|---|---|---|---|
| 1 | ESP32-S3 DevKitC-1 | 1 | Con WiFi. Verifica la serigrafía si es un clon |
| 2 | Pulsadores (push buttons) | 6 (mejor 8) | 12x12 mm con tapa, o 6x6 mm. Los 2 extra son repuesto |
| 3 | Placa perforada | 1 | 9x15 cm, paso 2.54 mm, doble cara si se consigue |
| 4 | Header hembra de 22 pines | 2 | Socket para el ESP32-S3. Medir la separación entre sus dos filas antes de soldar |
| 5 | Cable | ~2 m | AWG 22-26, rígido para la placa |
| 6 | Cable USB de datos | 1 | USB-C. Programar y alimentar |
| 7 | Estaño y flux | 1 | 60/40 con núcleo de resina, 0.8 mm |
| 8 | Base de la maqueta | 1 | Acrílico, MDF o cartón paja |
| 9 | Tornillos M3 y separadores | 4 de cada | Fijar la placa a la base |

### Herramientas

Cautín (30-60 W), multímetro, pinzas, alicate de corte, malla desoldadora.

### Opcionales

| Componente | Para qué |
|---|---|
| Condensadores de 100 nF (6) | Antirrebote por hardware si hay falsos disparos |
| Borneras o conectores JST (7) | Si los botones van fuera de la placa (volante y pedales) |
| Header macho | Sacar pines o conectar cables |

## 4. Asignación de pines (ESP32-S3)

Cada botón va entre un GPIO y GND. Con `INPUT_PULLUP` el pin lee HIGH en reposo y LOW al pulsar.

| Posición | Botón | GPIO | Comando MQTT |
|---|---|---|---|
| 1 | Izquierda | 14 | `IZQUIERDA` |
| 2 | Derecha | 13 | `DERECHA` |
| 3 | Encender | 12 | `ENCENDER` |
| 4 | Apagar | 11 | `FRENAR` (ver pendientes) |
| 5 | Subir marcha | 10 | `SUBIR` |
| 6 | Bajar marcha | 9 | `BAJAR` |

Los GPIO 9 a 14 son contiguos en un mismo header, quedan junto a GND y no son pines de arranque ni reservados.

### Pines a evitar en el ESP32-S3

- GPIO 0, 3, 45 y 46: pines de arranque (strapping).
- GPIO 19 y 20: USB nativo.
- GPIO 43 y 44: UART0 (puerto serie).
- GPIO 26 a 32: memoria flash. GPIO 33 a 37: PSRAM octal en módulos N8R8 y N16R8.
- GPIO 38 o 48: LED RGB, según la versión de la placa.
- Los GPIO 22 a 25 no existen en el S3.

## 5. Montaje en la placa perforada

Disposición (vista superior): ESP32-S3 abajo a la izquierda con el USB hacia el borde izquierdo, y los 6 botones en una fila arriba.

Con el USB a la izquierda y los pines hacia arriba, la fila de arriba queda así, de izquierda a derecha: GND, 5V, 14, 13, 12, 11, 10, 9 y los demás. El 5V queda pegado a GND y al GPIO 14: no los junten al soldar.

Pasos:
1. Suelda los dos headers hembra para el ESP32-S3.
2. Suelda los 6 botones en fila, a unos 2 cm entre sí, en el orden de la tabla.
3. Tiende un bus de GND con un solo cable corrido por encima de los botones. Una al bus una pata de cada botón, y el bus al pin GND del ESP32.
4. Une la otra pata de cada botón a su GPIO. Hazlo en escalera: el GPIO más a la izquierda sube más alto, para que los cables no se crucen.
5. Con el multímetro en continuidad, antes de enchufar el ESP32: cada botón debe estar abierto en reposo y cerrar al pulsarlo, y ningún GPIO debe tener continuidad con GND sin pulsar.

Nota sobre los botones de 4 patas: las dos patas del mismo lado están unidas por dentro. Usa patas en diagonal, una al GPIO y otra a GND. Si cableas las dos del mismo lado, el botón queda siempre cerrado.

## 6. Firmware (ESP32-S3)

### Arduino IDE
- Placa: `ESP32S3 Dev Module` (soporte de placas ESP32 de Espressif).
- Librería: PubSubClient (Nick O'Leary).
- `USB CDC On Boot`: activado si programas por el puerto USB nativo, desactivado si usas el puerto UART. El modo USB (Web Serial) del simulador debe ir por el mismo puerto que uses para el Monitor Serie.
- PSRAM: si el módulo la tiene, activar la opción que coincida (por ejemplo OPI para N8R8).

### Tabla de botones

```cpp
Boton botones[] = {
  {14, "IZQUIERDA", HIGH, 0},
  {13, "DERECHA",   HIGH, 0},
  {12, "ENCENDER",  HIGH, 0},
  {11, "FRENAR",    HIGH, 0},
  {10, "SUBIR",     HIGH, 0},
  { 9, "BAJAR",     HIGH, 0},
};
```

### Configuración a completar
- `WIFI_SSID`, `WIFI_PASS`.
- `MQTT_HOST`, `MQTT_PORT` (TCP Proxy de Railway), `MQTT_USER`, `MQTT_PASS`.
- `DEVICE_ID = "esp32-01"`.

### Comportamiento
- Antirrebote de 30 ms por software.
- Cada pulsación envía un solo comando. Mantener presionado no repite.
- Cada comando sale por MQTT y por el puerto serie, con el JSON `{"action":"ENCENDER"}`.
- Topic: `simulador/esp32-01/comando`. Estado en línea: `simulador/esp32-01/estado` (retenido).

## 7. Infraestructura (Railway)

1. Desplegar Eclipse Mosquitto desde una plantilla de Railway con autenticación, TCP proxy, WebSockets y volumen.
2. En Variables, anotar usuario y contraseña. No subirlos a GitHub.
3. En Settings → Networking: el TCP Proxy (puerto interno 1883) lo usa el ESP32, y el dominio público HTTPS lo usa el navegador con `wss://<dominio>/mqtt`.
4. Probar con `mosquitto_sub` y `mosquitto_pub` desde la computadora. No avanzar al ESP32 hasta que esto funcione.

Seguridad: el TCP Proxy no cifra y la contraseña viaja en texto claro. Es aceptable para un proyecto académico, pero no reutilices esa contraseña. Las variables `NEXT_PUBLIC_*` son visibles para cualquiera que abra la web.

## 8. Software web (Next.js)

### Integración MQTT (según el README)
1. `npm install mqtt`.
2. Variables en `.env.local` y en Railway (antes del build): `NEXT_PUBLIC_MQTT_URL`, `NEXT_PUBLIC_MQTT_USER`, `NEXT_PUBLIC_MQTT_PASS`, `NEXT_PUBLIC_MQTT_DEVICE`.
3. Crear `lib/use-mqtt-commands.ts` y llamarlo en `components/simulator/simulator.tsx`: `const mqttConnected = useMqttCommands(command)`.

### Cambios por el nuevo modelo de conducción
1. En `lib/use-mqtt-commands.ts`: cambiar `'ACELERAR'` por `'ENCENDER'` en `VALID`.
2. En el simulador (función `command`, teclado, botones en pantalla y modo USB):
   - `ENCENDER`: enciende el motor y el carro avanza solo, empezando en 1ª.
   - `SUBIR` y `BAJAR`: cambian la marcha, que fija la velocidad objetivo. El simulador acelera o desacelera de forma gradual hacia esa velocidad.
   - `FRENAR`: frena hasta detener el carro. Con el carro detenido, la siguiente pulsación apaga el motor (según lo decidan).
3. Reglas de faltas a actualizar:
   - "Aceleró en un STOP" pasa a "cruzó el STOP sin frenar".
   - "Pasó el semáforo en rojo en marcha".
   - Marcha demasiado alta en una curva o al acercarse a un STOP.
   - Choques, según la pista virtual.

### Reporte con IA
`/api/report` envía el registro de eventos a DeepSeek y devuelve faltas y recomendaciones. `DEEPSEEK_API_KEY` no lleva el prefijo `NEXT_PUBLIC_`.

## 9. Pruebas

1. Continuidad de los botones con el multímetro (sección 5).
2. Cada botón imprime su JSON en el Monitor Serie.
3. Broker: publicar desde la computadora y ver el mensaje en un suscriptor.
4. Web sin ESP32: publicar `{"action":"ENCENDER"}` con `mosquitto_pub` y comprobar que el carro arranca.
5. Punta a punta: cada botón físico mueve el simulador.
6. Provocar una infracción (por ejemplo, pasar un semáforo en rojo) y ver el evento en "Eventos de conducción".
7. Terminar la sesión y pedir las recomendaciones de la IA.

## 10. Riesgos

| Riesgo | Mitigación |
|---|---|
| El WiFi de la universidad bloquea puertos o pide un portal de login | Usar el hotspot de un celular en la demo |
| Latencia por pasar por Railway | Probar antes. El modo USB queda como respaldo |
| Falsos disparos de los botones | Aumentar el antirrebote o agregar un condensador de 100 nF |
| Cortocircuito entre 5V, GND y GPIO 14 en el header | Revisar con el multímetro antes de energizar |
| Clon del ESP32-S3 con otro orden de pines | Verificar la serigrafía antes de soldar |

## 11. Lista de tareas

### Hardware
- [ ] Comprar los materiales (sección 3).
- [ ] Confirmar la separación entre las filas de pines del ESP32-S3 y los headers.
- [ ] Soldar headers y botones.
- [ ] Tender el bus de GND y los cables a los GPIO.
- [ ] Probar la continuidad.

### Firmware
- [ ] Configurar Arduino IDE para el S3.
- [ ] Actualizar la tabla de botones y las credenciales.
- [ ] Probar los comandos por el Monitor Serie y por MQTT.

### Infraestructura
- [ ] Desplegar Mosquitto en Railway y probarlo desde la computadora.

### Software
- [ ] Integrar el hook MQTT en el simulador.
- [ ] Implementar `ENCENDER`, la velocidad por marcha y `FRENAR`/apagar.
- [ ] Actualizar las reglas de faltas.
- [ ] Probar el reporte con IA.

### Cierre
- [ ] Resolver los pendientes de la sección 2.
- [ ] Prueba punta a punta con el hotspot del celular.
- [ ] Preparar la demo y la sustentación.
