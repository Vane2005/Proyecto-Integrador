#include <Arduino.h>
#include <WiFi.h>
#include <PubSubClient.h>
#include "botones.h"
#include "secrets.h"  // copia include/secrets.example.h a include/secrets.h y complétalo

const char* DEVICE_ID = "esp32-01";
const unsigned long REINTENTO_MQTT_MS = 5000;

struct Boton {
  uint8_t pin;
  const char* comando;
  Antirrebote filtro;
};

// Orden de la maqueta, de izquierda a derecha.
Boton botones[] = {
  {14, "IZQUIERDA", {}},
  {13, "DERECHA", {}},
  {12, "ENCENDER", {}},
  {11, "FRENAR", {}},
  {10, "SUBIR", {}},
  {9, "BAJAR", {}},
};

WiFiClient wifiClient;
PubSubClient mqtt(wifiClient);
char topicComando[64];
char topicEstado[64];
unsigned long ultimoIntentoMqtt = 0;
bool wifiAvisado = false;

void conectarMqtt() {
  // shortcut: connect() bloquea ~3 s si el broker no responde; en ese lapso no se leen botones. Aceptable para la demo.
  Serial.print("# MQTT conectando... ");
  if (mqtt.connect(DEVICE_ID, MQTT_USER, MQTT_PASS, topicEstado, 0, true, "offline")) {
    mqtt.publish(topicEstado, "online", true);
    Serial.println("OK");
  } else {
    Serial.printf("fallo rc=%d\n", mqtt.state());
  }
}

void enviarComando(const char* comando) {
  char payload[40];
  if (!payloadComando(comando, payload, sizeof payload)) return;
  Serial.println(payload);  // modo USB (Web Serial)
  if (mqtt.connected()) mqtt.publish(topicComando, payload);
}

void setup() {
  Serial.begin(115200);
  for (Boton& b : botones) pinMode(b.pin, INPUT_PULLUP);

  snprintf(topicComando, sizeof topicComando, "simulador/%s/comando", DEVICE_ID);
  snprintf(topicEstado, sizeof topicEstado, "simulador/%s/estado", DEVICE_ID);

  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  WiFi.begin(WIFI_SSID, WIFI_PASS);  // no bloquea: el loop sigue leyendo botones
  mqtt.setServer(MQTT_HOST, MQTT_PORT);
  Serial.println("# Iniciado. Los botones ya funcionan por USB.");
}

void loop() {
  const bool wifiOk = WiFi.status() == WL_CONNECTED;
  if (wifiOk != wifiAvisado) {
    wifiAvisado = wifiOk;
    if (wifiOk) Serial.printf("# WiFi OK %s\n", WiFi.localIP().toString().c_str());
    else Serial.println("# WiFi desconectado, reintentando...");
  }

  if (wifiOk && !mqtt.connected() && millis() - ultimoIntentoMqtt > REINTENTO_MQTT_MS) {
    ultimoIntentoMqtt = millis();
    conectarMqtt();
  }
  mqtt.loop();

  const unsigned long ahora = millis();
  for (Boton& b : botones) {
    if (b.filtro.presionado(digitalRead(b.pin) == HIGH, ahora)) enviarComando(b.comando);
  }
}
