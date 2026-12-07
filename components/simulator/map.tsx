import { Crosshair, Navigation, ZoomIn, ZoomOut } from 'lucide-react'
import { routes, type RouteId } from './routes'
import { signalAt, trafficControls } from './traffic-controls'

type Props = { x: number; y: number; angle: number; seconds: number; running: boolean; route: RouteId }

export function DrivingMap({ x, y, angle, seconds, running, route }: Props) {
  const selectedRoute = routes[route]
  return <div className="map-frame" role="img" aria-label={`Mapa de la simulación. Ruta ${selectedRoute.name}. Vehículo en posición ${Math.round(x)}, ${Math.round(y)}. Los semáforos cambian de rojo a verde cada 12 segundos.`}>
    <div className="map-image" />
    <svg className="route-overlay" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><polyline points={selectedRoute.points} />{trafficControls.map(control => control.axis === 'y' ? <line key={control.id} x1={control.lane - 2} x2={control.lane + 2} y1={control.line} y2={control.line} /> : <line key={control.id} x1={control.line} x2={control.line} y1={control.lane - 2} y2={control.lane + 2} />)}</svg>
    <div className="route-destination" style={{ left: `${selectedRoute.destination.x}%`, top: `${selectedRoute.destination.y}%` }} aria-hidden="true"><span /></div>
    <div className="map-label"><span className="map-label-icon"><Navigation size={15} fill="currentColor" /></span><span><strong>Zona urbana</strong><small>{selectedRoute.name}</small></span></div>
    <div className="map-compass"><Navigation size={17} fill="currentColor" /><span>N</span></div>
    {trafficControls.map(control => control.kind === 'stop'
      ? <div key={control.id} className="stop-sign" style={{ left: `${control.marker.x}%`, top: `${control.marker.y}%` }} title="Señal de pare">PARE</div>
      : <div key={control.id} className="map-signal" style={{ left: `${control.marker.x}%`, top: `${control.marker.y}%` }} title={`Semáforo ${signalAt(seconds, control.phase) === 'red' ? 'rojo' : 'verde'}`}><span className={signalAt(seconds, control.phase) === 'red' ? 'signal-on red' : 'signal-off'} /><span className={signalAt(seconds, control.phase) === 'green' ? 'signal-on green' : 'signal-off'} /></div>)}
    <div className="car-marker" style={{ left: `${x}%`, top: `${y}%`, transform: `translate(-50%, -50%) rotate(${angle}deg)` }}><div className="car-roof" /><div className="car-window" /><div className="car-rear" /></div>
    {!running && <div className="map-hint"><span className="hint-dot" /> Listo para comenzar</div>}
    <div className="map-tools" aria-hidden="true"><ZoomIn size={17} /><ZoomOut size={17} /><Crosshair size={17} /></div>
    <div className="map-footer">ENTORNO DE SIMULACIÓN <span>·</span> RUTALAB</div>
  </div>
}
