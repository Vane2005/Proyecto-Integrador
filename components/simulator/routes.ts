export const routes = {
  derecha: {
    name: 'Hacia el parque',
    instruction: 'En la intersección, gira a la derecha',
    turn: 'DERECHA',
    points: '51,94 51,50 98,50',
    destination: { x: 98, y: 50 },
  },
  izquierda: {
    name: 'Hacia el centro',
    instruction: 'En la intersección, gira a la izquierda',
    turn: 'IZQUIERDA',
    points: '51,94 51,50 10,50',
    destination: { x: 10, y: 50 },
  },
  recto: {
    name: 'Avenida principal',
    instruction: 'En la intersección, continúa de frente',
    turn: 'RECTO',
    points: '51,94 51,8',
    destination: { x: 51, y: 8 },
  },
} as const

export type RouteId = keyof typeof routes
