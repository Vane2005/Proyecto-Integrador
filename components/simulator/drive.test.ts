import { test } from 'node:test'
import assert from 'node:assert/strict'
import { initial, parseCommand, reducer, type Action, type State } from './drive.ts'

const run = (state: State, ...actions: Action[]) => actions.reduce(reducer, state)
const ticks = (state: State, n: number) => run(state, ...Array.from({ length: n }, () => ({ type: 'tick' }) as Action))
const cmd = (command: Parameters<typeof parseCommand>[0]) => ({ type: 'command', command: parseCommand(command)! }) as Action
const started = () => run(initial, { type: 'start' })
const names = (state: State) => state.events.map(event => event.name)

test('ENCENDER arranca en 1ª y acelera gradualmente hasta 10 km/h', () => {
  const on = run(started(), cmd('ENCENDER'))
  assert.equal(on.engine, true)
  assert.equal(on.gear, 1)
  assert.equal(ticks(on, 1).speed, 1)
  assert.equal(ticks(on, 30).speed, 10)
})

test('SUBIR a 3ª lleva la velocidad a 30 km/h de forma gradual', () => {
  const third = run(started(), cmd('ENCENDER'), cmd('SUBIR'), cmd('SUBIR'))
  assert.equal(third.gear, 3)
  assert.equal(ticks(third, 10).speed, 10)
  assert.equal(ticks(third, 40).speed, 30)
})

test('las marchas no cambian con el motor apagado y se limitan a 1–5', () => {
  assert.equal(run(started(), cmd('SUBIR')).gear, 1)
  const on = run(started(), cmd('ENCENDER'))
  assert.equal(run(on, ...Array(8).fill(cmd('SUBIR'))).gear, 5)
  assert.equal(run(on, cmd('BAJAR')).gear, 1)
})

test('FRENAR detiene el carro y se queda detenido; ENCENDER lo vuelve a mover', () => {
  const moving = ticks(run(started(), cmd('ENCENDER')), 20)
  const stopped = ticks(run(moving, cmd('FRENAR')), 10)
  assert.equal(stopped.speed, 0)
  assert.equal(ticks(stopped, 10).speed, 0)
  assert.equal(stopped.engine, true)
  assert.ok(ticks(run(stopped, cmd('ENCENDER')), 5).speed > 0)
})

test('FRENAR con el carro detenido apaga el motor (también justo después de encender)', () => {
  const moving = ticks(run(started(), cmd('ENCENDER')), 20)
  const off = run(ticks(run(moving, cmd('FRENAR')), 10), cmd('FRENAR'))
  assert.equal(off.engine, false)
  assert.equal(run(started(), cmd('ENCENDER'), cmd('FRENAR')).engine, false)
})

test('detenerse antes del PARE no genera falta; no detenerse sí', () => {
  // entrada-pare: línea y=84, carril x=51, se avanza hacia y decreciente desde y=94.
  const near = { ...started(), engine: true, speed: 10, gear: 1, y: 86 }
  const stoppedThenGo = ticks(run(ticks(run(near, cmd('FRENAR')), 10), cmd('ENCENDER')), 40)
  assert.ok(stoppedThenGo.y < 84)
  assert.ok(!names(stoppedThenGo).includes('No respetó la señal de pare'))
  const ranIt = ticks(near, 40)
  assert.ok(names(ranIt).includes('No respetó la señal de pare'))
})

test('marcha alta en la zona del PARE genera la falta una sola vez', () => {
  const fast = { ...started(), engine: true, speed: 30, gear: 3, y: 97 }
  const passed = ticks(fast, 60)
  assert.equal(names(passed).filter(name => name === 'Marcha demasiado alta al acercarse a un PARE').length, 1)
})

test('girar en la intersección con marcha ≥ 3 genera falta', () => {
  const atCrossing = { ...started(), engine: true, speed: 30, gear: 3, y: 50 }
  assert.ok(names(run(atCrossing, cmd('DERECHA'))).includes('Giró con una marcha demasiado alta'))
  assert.ok(!names(run({ ...atCrossing, gear: 2 }, cmd('DERECHA'))).includes('Giró con una marcha demasiado alta'))
})

test('chocar contra el borde detiene el carro y permite girar para salir', () => {
  const nearEdge = { ...started(), engine: true, speed: 30, gear: 3, y: 2.2, crossed: ['entrada-pare', 'cruce-principal', 'avenida-pare'] }
  const crashed = ticks(nearEdge, 3)
  assert.equal(crashed.speed, 0)
  assert.deepEqual(names(crashed), ['Chocó contra el borde de la vía'])
  assert.equal(run(crashed, cmd('DERECHA')).angle, 90)
})

test('sin motor no se puede girar; los comandos se ignoran fuera del recorrido', () => {
  assert.equal(run(started(), cmd('DERECHA')).angle, 0)
  assert.equal(run(initial, cmd('ENCENDER')).engine, false)
})

test('parseCommand acepta JSON y texto, rechaza lo demás', () => {
  assert.equal(parseCommand('{"action":"encender"}'), 'ENCENDER')
  assert.equal(parseCommand(' frenar \r'), 'FRENAR')
  assert.equal(parseCommand('ACELERAR'), null)
  assert.equal(parseCommand('Conectando a WiFi....'), null)
  assert.equal(parseCommand('{"action":5}'), null)
  assert.equal(parseCommand('{bad json'), null)
})
