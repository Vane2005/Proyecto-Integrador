#include <unity.h>
#include <string.h>
#include "botones.h"

void setUp() {}
void tearDown() {}

void test_pulsacion_limpia_dispara_una_vez() {
  Antirrebote b;
  TEST_ASSERT_FALSE(b.presionado(false, 100));  // recién presionado: aún no estable
  TEST_ASSERT_FALSE(b.presionado(false, 120));
  TEST_ASSERT_TRUE(b.presionado(false, 130));   // 30 ms estable
  TEST_ASSERT_FALSE(b.presionado(false, 500));  // mantener no repite
  TEST_ASSERT_FALSE(b.presionado(true, 600));   // soltar no dispara
  TEST_ASSERT_FALSE(b.presionado(true, 700));
}

void test_rebote_no_genera_pulsaciones_extra() {
  Antirrebote b;
  int disparos = 0;
  bool rebote[] = {false, true, false, true, false};  // rebote cada 5 ms
  unsigned long t = 1000;
  for (bool nivel : rebote) disparos += b.presionado(nivel, t += 5);
  for (int i = 0; i < 10; i++) disparos += b.presionado(false, t += 5);
  TEST_ASSERT_EQUAL(1, disparos);
}

void test_glitch_corto_se_ignora() {
  Antirrebote b;
  TEST_ASSERT_FALSE(b.presionado(false, 100));
  TEST_ASSERT_FALSE(b.presionado(true, 110));   // ruido de 10 ms
  TEST_ASSERT_FALSE(b.presionado(true, 200));
}

void test_dos_pulsaciones_separadas_cuentan_dos() {
  Antirrebote b;
  int disparos = 0;
  unsigned long t = 0;
  for (int i = 0; i < 2; i++) {
    for (int k = 0; k < 10; k++) disparos += b.presionado(false, t += 10);
    for (int k = 0; k < 10; k++) disparos += b.presionado(true, t += 10);
  }
  TEST_ASSERT_EQUAL(2, disparos);
}

void test_payload_json() {
  char buf[40];
  TEST_ASSERT_TRUE(payloadComando("ENCENDER", buf, sizeof buf));
  TEST_ASSERT_EQUAL_STRING("{\"action\":\"ENCENDER\"}", buf);
  char corto[8];
  TEST_ASSERT_FALSE(payloadComando("ENCENDER", corto, sizeof corto));
}

int main() {
  UNITY_BEGIN();
  RUN_TEST(test_pulsacion_limpia_dispara_una_vez);
  RUN_TEST(test_rebote_no_genera_pulsaciones_extra);
  RUN_TEST(test_glitch_corto_se_ignora);
  RUN_TEST(test_dos_pulsaciones_separadas_cuentan_dos);
  RUN_TEST(test_payload_json);
  return UNITY_END();
}
