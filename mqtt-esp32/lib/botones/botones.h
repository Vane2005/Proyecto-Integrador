#pragma once
// Lógica pura de los botones (sin Arduino) para poder probarla en la PC con `pio test -e native`.
#include <stddef.h>
#include <stdio.h>

// Antirrebote: un nivel nuevo solo se acepta si se mantiene estable `ms` milisegundos.
// Niveles: true = HIGH (suelto, pull-up), false = LOW (presionado).
struct Antirrebote {
  bool estable = true;
  bool ultimaLectura = true;
  unsigned long ultimoCambio = 0;

  // Devuelve true una sola vez por pulsación (flanco suelto -> presionado ya estable).
  bool presionado(bool nivel, unsigned long ahora, unsigned long ms = 30) {
    if (nivel != ultimaLectura) {
      ultimaLectura = nivel;
      ultimoCambio = ahora;
    }
    if (ahora - ultimoCambio >= ms && nivel != estable) {
      estable = nivel;
      return !estable;
    }
    return false;
  }
};

// Escribe {"action":"<comando>"} en buf. Devuelve false si no cabe.
inline bool payloadComando(const char* comando, char* buf, size_t tam) {
  int n = snprintf(buf, tam, "{\"action\":\"%s\"}", comando);
  return n > 0 && (size_t)n < tam;
}
