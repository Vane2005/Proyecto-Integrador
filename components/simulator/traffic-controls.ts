type TrafficControl = {
  id: string
  kind: 'stop' | 'light'
  axis: 'x' | 'y'
  direction: 1 | -1
  line: number
  lane: number
  marker: { x: number; y: number }
  phase?: number
}

export const trafficControls: TrafficControl[] = [
  { id: 'entrada-pare', kind: 'stop', axis: 'y', direction: -1, line: 84, lane: 51, marker: { x: 54, y: 84 } },
  { id: 'cruce-principal', kind: 'light', axis: 'y', direction: -1, line: 59, lane: 51, marker: { x: 54, y: 59 } },
  { id: 'centro-pare', kind: 'stop', axis: 'x', direction: -1, line: 36, lane: 50, marker: { x: 36, y: 44 } },
  { id: 'centro-semaforo', kind: 'light', axis: 'x', direction: -1, line: 16, lane: 50, marker: { x: 16, y: 44 }, phase: 12 },
  { id: 'parque-pare', kind: 'stop', axis: 'x', direction: 1, line: 73, lane: 50, marker: { x: 73, y: 44 } },
  { id: 'parque-semaforo', kind: 'light', axis: 'x', direction: 1, line: 93, lane: 50, marker: { x: 93, y: 44 }, phase: 12 },
  { id: 'avenida-pare', kind: 'stop', axis: 'y', direction: -1, line: 27, lane: 51, marker: { x: 54, y: 27 } },
]

export const signalAt = (seconds: number, phase = 0) => Math.floor((seconds + phase) / 12) % 2 === 0 ? 'red' : 'green'

type Position = { x: number; y: number }

export function isApproachingStop(control: TrafficControl, position: Position) {
  if (control.kind !== 'stop') return false
  const along = position[control.axis]
  const across = position[control.axis === 'x' ? 'y' : 'x']
  const distanceBeforeLine = (control.line - along) * control.direction
  return Math.abs(across - control.lane) <= 5 && distanceBeforeLine >= 0 && distanceBeforeLine <= 14
}

export function crossedControl(control: TrafficControl, previous: Position, next: Position) {
  const before = (control.line - previous[control.axis]) * control.direction
  const after = (control.line - next[control.axis]) * control.direction
  const crossAxis = control.axis === 'x' ? 'y' : 'x'
  return before > 0 && after <= 0 && Math.abs(previous[crossAxis] - control.lane) <= 5
}
