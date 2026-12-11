import { routes, type RouteId } from './routes.ts'
import { crossedControl, isApproachingStop, signalAt, trafficControls } from './traffic-controls.ts'

export const COMMANDS = ['IZQUIERDA', 'DERECHA', 'ENCENDER', 'FRENAR', 'SUBIR', 'BAJAR'] as const
export type Command = (typeof COMMANDS)[number]

export const EVENT_NAMES = [
  'No respetó la señal de pare',
  'Pasó el semáforo en rojo',
  'Giro contrario a la ruta indicada',
  'Marcha demasiado alta al acercarse a un PARE',
  'Giró con una marcha demasiado alta',
  'Chocó contra el borde de la vía',
] as const
export type EventName = (typeof EVENT_NAMES)[number]
export type DriveEvent = { name: EventName; at: number }

// Velocidad objetivo (km/h) por marcha; índice 0 sin uso.
export const GEAR_SPEEDS = [0, 10, 20, 30, 45, 60]
const ACCEL_PER_TICK = 1
const DECEL_PER_TICK = 2
const HIGH_GEAR = 3
const MIN_POS = 2
const MAX_POS = 98

export type State = {
  route: RouteId
  status: 'ready' | 'running' | 'paused' | 'finished'
  engine: boolean
  braking: boolean
  speed: number
  gear: number
  x: number
  y: number
  angle: number
  seconds: number
  events: DriveEvent[]
  stoppedAt: string[]
  crossed: string[]
  warnedGear: string[]
  turned: boolean
}
export type Action = { type: 'start' | 'pause' | 'resume' | 'finish' | 'reset' | 'tick' } | { type: 'command'; command: Command } | { type: 'selectRoute'; route: RouteId }

export const initial: State = { route: 'derecha', status: 'ready', engine: false, braking: false, speed: 0, gear: 1, x: 51, y: 94, angle: 0, seconds: 0, events: [], stoppedAt: [], crossed: [], warnedGear: [], turned: false }

const addEvent = (events: DriveEvent[], name: EventName, at: number) => [...events, { name, at }]

/** Acepta `{"action":"X"}` o texto plano; cualquier otra cosa (logs del ESP32, basura) devuelve null. */
export function parseCommand(raw: string): Command | null {
  let value = raw.trim().toUpperCase()
  try {
    const parsed = JSON.parse(raw)
    if (parsed && typeof parsed === 'object') value = typeof parsed.action === 'string' ? parsed.action.toUpperCase() : ''
  } catch { /* texto plano */ }
  return (COMMANDS as readonly string[]).includes(value) ? (value as Command) : null
}

function applyCommand(state: State, command: Command): State {
  if (command === 'ENCENDER') return state.engine ? { ...state, braking: false } : { ...state, engine: true, braking: false, gear: 1 }
  if (!state.engine) return state
  if (command === 'FRENAR') return state.speed === 0 ? { ...state, engine: false, braking: false } : { ...state, braking: true }
  if (command === 'SUBIR') return { ...state, gear: Math.min(5, state.gear + 1) }
  if (command === 'BAJAR') return { ...state, gear: Math.max(1, state.gear - 1) }
  const atCrossing = state.y <= 58 && state.y >= 44 && state.x >= 46 && state.x <= 56
  let events = state.events
  if (atCrossing && command !== routes[state.route].turn && !state.turned) events = addEvent(events, 'Giro contrario a la ruta indicada', state.seconds)
  if (atCrossing && state.gear >= HIGH_GEAR) events = addEvent(events, 'Giró con una marcha demasiado alta', state.seconds)
  return { ...state, angle: (state.angle + (command === 'DERECHA' ? 90 : -90) + 360) % 360, turned: state.turned || atCrossing, events }
}

function tick(state: State): State {
  const target = state.engine && !state.braking ? GEAR_SPEEDS[state.gear] : 0
  let speed = state.speed < target ? Math.min(target, state.speed + ACCEL_PER_TICK) : Math.max(target, state.speed - DECEL_PER_TICK)
  const radians = state.angle * Math.PI / 180
  const distance = speed * 0.012
  const rawX = state.x + Math.sin(radians) * distance
  const rawY = state.y - Math.cos(radians) * distance
  const x = Math.max(MIN_POS, Math.min(MAX_POS, rawX))
  const y = Math.max(MIN_POS, Math.min(MAX_POS, rawY))
  let events = state.events
  let braking = state.braking
  let { stoppedAt, warnedGear } = state

  if (speed > 0 && (x !== rawX || y !== rawY)) {
    events = addEvent(events, 'Chocó contra el borde de la vía', state.seconds)
    speed = 0
    braking = true
  }
  const pending = trafficControls.filter(control => !state.crossed.includes(control.id) && isApproachingStop(control, state))
  if (speed === 0 && state.speed > 0) stoppedAt = [...new Set([...stoppedAt, ...pending.map(control => control.id)])]
  if (speed > 0 && state.gear >= HIGH_GEAR) {
    for (const control of pending.filter(control => !warnedGear.includes(control.id))) {
      events = addEvent(events, 'Marcha demasiado alta al acercarse a un PARE', state.seconds)
      warnedGear = [...warnedGear, control.id]
    }
  }
  const newlyCrossed = trafficControls.filter(control => !state.crossed.includes(control.id) && crossedControl(control, state, { x, y }))
  for (const control of newlyCrossed) {
    if (control.kind === 'stop' && !stoppedAt.includes(control.id)) events = addEvent(events, 'No respetó la señal de pare', state.seconds)
    if (control.kind === 'light' && signalAt(state.seconds, control.phase) === 'red') events = addEvent(events, 'Pasó el semáforo en rojo', state.seconds)
  }
  return { ...state, speed, braking, x, y, seconds: state.seconds + 0.1, events, stoppedAt, warnedGear, crossed: [...state.crossed, ...newlyCrossed.map(control => control.id)] }
}

export function reducer(state: State, action: Action): State {
  if (action.type === 'selectRoute') return state.status === 'running' || state.status === 'paused' ? state : { ...initial, route: action.route }
  if (action.type === 'start' || action.type === 'reset') return { ...initial, route: state.route, status: action.type === 'start' ? 'running' : 'ready' }
  if (action.type === 'pause') return state.status === 'running' ? { ...state, status: 'paused' } : state
  if (action.type === 'resume') return state.status === 'paused' ? { ...state, status: 'running' } : state
  if (action.type === 'finish') return state.status === 'running' || state.status === 'paused' ? { ...state, status: 'finished', speed: 0, engine: false } : state
  if (state.status !== 'running') return state
  if (action.type === 'command') return applyCommand(state, action.command)
  if (action.type === 'tick') return tick(state)
  return state
}
