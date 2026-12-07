'use client'

import { useCallback, useEffect, useReducer, useRef, useState } from 'react'
import { Activity, ArrowDown, ArrowDownLeft, ArrowDownRight, ArrowLeft, ArrowRight, ArrowUp, ArrowUpRight, BarChart3, Check, ChevronDown, CircleHelp, Clock3, Cpu, FileText, Gauge, Lightbulb, Map, Pause, Play, Radio, RotateCcw, ShieldCheck, Sparkles, Square, TriangleAlert, Unplug, X, Zap } from 'lucide-react'
import { DrivingMap } from './map'
import { routes, type RouteId } from './routes'
import { crossedControl, isApproachingStop, signalAt, trafficControls } from './traffic-controls'

type EventName = 'No respetó la señal de pare' | 'Pasó el semáforo en rojo' | 'Giro contrario a la ruta indicada'
type DriveEvent = { name: EventName; at: number }
type Command = 'ACELERAR' | 'FRENAR' | 'IZQUIERDA' | 'DERECHA' | 'SUBIR' | 'BAJAR'
type State = { route: RouteId; status: 'ready' | 'running' | 'paused' | 'finished'; speed: number; gear: number; x: number; y: number; angle: number; seconds: number; events: DriveEvent[]; stoppedAt: string[]; crossed: string[]; turned: boolean }
type Action = { type: 'start' | 'pause' | 'resume' | 'finish' | 'reset' | 'tick' } | { type: 'command'; command: Command } | { type: 'selectRoute'; route: RouteId }
const initial: State = { route: 'derecha', status: 'ready', speed: 0, gear: 1, x: 51, y: 94, angle: 0, seconds: 0, events: [], stoppedAt: [], crossed: [], turned: false }
const addEvent = (events: DriveEvent[], name: EventName, at: number) => [...events, { name, at }]
function reducer(state: State, action: Action): State {
  if (action.type === 'selectRoute') return state.status === 'running' || state.status === 'paused' ? state : { ...initial, route: action.route }
  if (action.type === 'start' || action.type === 'reset') return { ...initial, route: state.route, status: action.type === 'start' ? 'running' : 'ready' }
  if (action.type === 'pause') return state.status === 'running' ? { ...state, status: 'paused' } : state
  if (action.type === 'resume') return state.status === 'paused' ? { ...state, status: 'running' } : state
  if (action.type === 'finish') return state.status === 'running' || state.status === 'paused' ? { ...state, status: 'finished', speed: 0 } : state
  if (state.status !== 'running') return state
  if (action.type === 'command') {
    if (action.command === 'ACELERAR') return { ...state, speed: Math.min(60, state.speed + 8) }
    if (action.command === 'FRENAR') {
      const speed = Math.max(0, state.speed - 12)
      const stoppedAt = speed === 0 && state.speed > 0
        ? [...new Set([...state.stoppedAt, ...trafficControls.filter(control => !state.crossed.includes(control.id) && isApproachingStop(control, state)).map(control => control.id)])]
        : state.stoppedAt
      return { ...state, speed, stoppedAt }
    }
    if (action.command === 'SUBIR') return { ...state, gear: Math.min(5, state.gear + 1) }
    if (action.command === 'BAJAR') return { ...state, gear: Math.max(1, state.gear - 1) }
    if (state.speed === 0) return state
    const atCrossing = state.y <= 58 && state.y >= 44 && state.x >= 46 && state.x <= 56
    const wrong = atCrossing && action.command !== routes[state.route].turn && !state.turned
    return { ...state, angle: (state.angle + (action.command === 'DERECHA' ? 90 : -90) + 360) % 360, turned: state.turned || atCrossing, events: wrong ? addEvent(state.events, 'Giro contrario a la ruta indicada', state.seconds) : state.events }
  }
  if (action.type === 'tick') {
    const radians = state.angle * Math.PI / 180
    const distance = state.speed * 0.012
    const x = Math.max(2, Math.min(98, state.x + Math.sin(radians) * distance))
    const y = Math.max(2, Math.min(98, state.y - Math.cos(radians) * distance))
    const newlyCrossed = trafficControls.filter(control => !state.crossed.includes(control.id) && crossedControl(control, state, { x, y }))
    let events = state.events
    for (const control of newlyCrossed) {
      if (control.kind === 'stop' && !state.stoppedAt.includes(control.id)) events = addEvent(events, 'No respetó la señal de pare', state.seconds)
      if (control.kind === 'light' && signalAt(state.seconds, control.phase) === 'red') events = addEvent(events, 'Pasó el semáforo en rojo', state.seconds)
    }
    return { ...state, x, y, seconds: state.seconds + 0.1, events, crossed: [...state.crossed, ...newlyCrossed.map(control => control.id)] }
  }
  return state
}
const formatTime = (seconds: number) => `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`
const controls: { command: Command; label: string; keyLabel: string; icon: typeof ArrowUp }[] = [
  { command: 'ACELERAR', label: 'Acelerar', keyLabel: '↑', icon: ArrowUp }, { command: 'FRENAR', label: 'Frenar', keyLabel: '↓', icon: ArrowDown },
  { command: 'IZQUIERDA', label: 'Izquierda', keyLabel: '←', icon: ArrowLeft }, { command: 'DERECHA', label: 'Derecha', keyLabel: '→', icon: ArrowRight },
  { command: 'BAJAR', label: 'Bajar marcha', keyLabel: '−', icon: ArrowDownLeft }, { command: 'SUBIR', label: 'Subir marcha', keyLabel: '+', icon: ArrowUpRight },
]
type SerialPort = { open: (options: { baudRate: number }) => Promise<void>; close: () => Promise<void>; readable: ReadableStream<Uint8Array> | null }
type SerialAPI = { requestPort: () => Promise<SerialPort> }

export function Simulator() {
  const [state, dispatch] = useReducer(reducer, initial)
  const [connected, setConnected] = useState(false)
  const [serialMessage, setSerialMessage] = useState('')
  const [showConnection, setShowConnection] = useState(false)
  const [reportText, setReportText] = useState('')
  const [reportError, setReportError] = useState('')
  const [loadingReport, setLoadingReport] = useState(false)
  const portRef = useRef<SerialPort | null>(null)
  const readerRef = useRef<ReadableStreamDefaultReader<Uint8Array> | null>(null)
  const nearbyStop = trafficControls.find(control => !state.crossed.includes(control.id) && isApproachingStop(control, state))
  const command = useCallback((value: Command) => dispatch({ type: 'command', command: value }), [])

  useEffect(() => {
    if (state.status !== 'running') return
    const timer = window.setInterval(() => dispatch({ type: 'tick' }), 100)
    return () => window.clearInterval(timer)
  }, [state.status])
  useEffect(() => {
    const keys: Record<string, Command> = { ArrowUp: 'ACELERAR', ArrowDown: 'FRENAR', ArrowLeft: 'IZQUIERDA', ArrowRight: 'DERECHA', '+': 'SUBIR', '=': 'SUBIR', '-': 'BAJAR' }
    const onKey = (event: KeyboardEvent) => { if (event.repeat || event.isComposing || event.keyCode === 229 || !keys[event.key] || event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLSelectElement) return; event.preventDefault(); command(keys[event.key]) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [command])
  const connect = async () => {
    const serial = (navigator as Navigator & { serial?: SerialAPI }).serial
    if (!serial) { setSerialMessage('Web Serial no está disponible aquí. Usa Chrome o Edge en una conexión segura.'); return }
    try {
      const port = await serial.requestPort()
      await port.open({ baudRate: 115200 })
      portRef.current = port
      setConnected(true); setSerialMessage('ESP32 conectado a 115200 baudios.')
      if (!port.readable) throw new Error('El puerto no está disponible')
      const reader = port.readable.getReader(); readerRef.current = reader
      const decoder = new TextDecoder(); let buffer = ''
      try {
        while (true) {
          const { value, done } = await reader.read()
          if (done) break
          buffer += decoder.decode(value, { stream: true })
          const lines = buffer.split(/\r?\n/); buffer = lines.pop() || ''
          if (buffer.length > 1024) buffer = ''
          for (const line of lines) {
            let value = line.trim().toUpperCase()
            try { const parsed = JSON.parse(line); if (typeof parsed.action === 'string') value = parsed.action.toUpperCase() } catch { /* Plain-text commands are supported. */ }
            if (controls.some(item => item.command === value)) command(value as Command)
          }
        }
      } finally { reader.releaseLock(); readerRef.current = null; await port.close().catch(() => {}); portRef.current = null; setConnected(false) }
    } catch (error) { setConnected(false); setSerialMessage(error instanceof Error && error.name === 'NotFoundError' ? 'No se seleccionó ningún puerto.' : 'No se pudo conectar el puerto. Verifica el cable y que no esté en uso.'); if (portRef.current) { await portRef.current.close().catch(() => {}); portRef.current = null } }
  }
  const disconnect = async () => { await readerRef.current?.cancel(); setSerialMessage('Dispositivo desconectado.') }
  const generateReport = async () => {
    setLoadingReport(true); setReportError(''); setReportText('')
    try {
      const response = await fetch('/api/report', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ seconds: state.seconds, events: state.events.map(event => event.name) }) })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error || 'No se pudo generar el análisis.')
      setReportText(result.text)
    } catch (error) { setReportError(error instanceof Error ? error.message : 'No se pudo generar el análisis.') } finally { setLoadingReport(false) }
  }
  const reset = () => { dispatch({ type: 'reset' }); setReportText(''); setReportError('') }
  return <div className="app-shell">
    <aside className="sidebar">
      <a className="brand" href="#inicio"><span className="brand-mark"><span /></span><span>ruta<span className="brand-highlight">lab</span><small>DRIVING SIMULATOR</small></span></a>
      <div className="side-section-label">ESPACIO DE PRÁCTICA</div>
      <nav className="side-nav" aria-label="Navegación principal"><a href="#inicio" className="nav-active"><Map size={18} /> Simulador <span /></a><a href="#eventos"><Activity size={18} /> Eventos en vivo</a><a href="#reporte"><BarChart3 size={18} /> Reporte de sesión</a></nav>
      <div className="sidebar-bottom"><div className="side-help"><div className="side-help-icon"><Lightbulb size={18} /></div><strong>Aprende en cada ruta</strong><p>Practica, identifica errores y mejora tu conducción.</p></div><div className="side-version"><span>RUTALAB SIMULATOR</span><span>V 1.0</span></div></div>
    </aside>
    <main className="main-content" id="inicio">
      <header className="topbar"><div className="breadcrumb">ESPACIO DE PRÁCTICA <span>/</span> <strong>SIMULADOR</strong></div><div className="top-actions"><span className="top-online"><span /> Sistema listo</span><button className="help-button" onClick={() => setShowConnection(true)} aria-label="Ayuda de conexión"><CircleHelp size={19} /></button><span className="avatar">RL</span></div></header>
      <div className="content-wrap">
        <div className="page-heading"><div><div className="eyebrow"><span /> TU ESPACIO DE PRÁCTICA</div><h1>Simulador de conducción<span>.</span></h1><p>Una mejor forma de aprender a conducir, un recorrido a la vez.</p></div><button className={`connect-button ${connected ? 'is-connected' : ''}`} onClick={() => setShowConnection(true)}><span className="connection-icon"><Cpu size={17} /></span><span><small>DISPOSITIVO ESP32</small><strong>{connected ? 'Conectado' : 'Sin conectar'}</strong></span><ChevronDown size={16} /></button></div>
        <div className="dashboard-grid">
          <section className="simulation-card panel"><div className="panel-heading"><div><div className="section-kicker"><span className="tiny-dot" /> SIMULACIÓN EN VIVO</div><h2>Tu recorrido <span className="live-badge"><span /> {state.status === 'running' ? 'EN CURSO' : 'PRÁCTICA'}</span></h2></div><div className="map-heading-right"><label htmlFor="route-select">ELIGE TU RUTA</label><select id="route-select" value={state.route} disabled={state.status === 'running' || state.status === 'paused'} onChange={event => { dispatch({ type: 'selectRoute', route: event.target.value as RouteId }); setReportText(''); setReportError('') }}>{Object.entries(routes).map(([id, route]) => <option key={id} value={id}>{route.name}</option>)}</select></div></div>
            <DrivingMap x={state.x} y={state.y} angle={state.angle} seconds={state.seconds} running={state.status === 'running'} route={state.route} />
            <p className="traffic-hint" role="status">{state.status === 'running' && nearbyStop && state.stoppedAt.includes(nearbyStop.id) ? 'Pare registrado. Puedes continuar.' : 'En cada PARE, detente por completo antes de la línea blanca.'}</p>
            <div className="map-bottom"><div className="route-info"><div className="route-icon"><NavigationIcon /></div><div><span>PRÓXIMA INDICACIÓN</span><strong>{state.turned || (state.route === 'recto' && state.y < 44) ? 'Continúa tu recorrido' : routes[state.route].instruction}</strong></div></div><div className="map-actions">{state.status === 'ready' || state.status === 'finished' ? <button className="button button-primary" onClick={() => { setReportText(''); setReportError(''); dispatch({ type: 'start' }) }}><Play size={15} fill="currentColor" /> Iniciar simulación</button> : <><button className="button button-outline icon-button" onClick={() => dispatch({ type: state.status === 'paused' ? 'resume' : 'pause' })} aria-label={state.status === 'paused' ? 'Reanudar simulación' : 'Pausar simulación'}>{state.status === 'paused' ? <Play size={16} /> : <Pause size={16} />}</button><button className="button button-primary" onClick={() => dispatch({ type: 'finish' })}><Square size={13} fill="currentColor" /> Finalizar sesión</button></>}</div></div>
          </section>
          <aside className="right-column"><section className="panel status-panel"><div className="card-title"><div><span className="section-kicker">TELEMETRÍA</span><h2>Estado del vehículo</h2></div><span className="outline-icon"><Gauge size={18} /></span></div><div className="speed-display"><div className="speed-top"><span>VELOCIDAD ACTUAL</span><Gauge size={17} /></div><div className="speed-number">{state.speed}<span>km/h</span></div><div className="speed-track"><span style={{ width: `${state.speed / 60 * 100}%` }} /></div><div className="speed-scale"><span>0</span><span>30</span><span>60 km/h</span></div></div><div className="metric-grid"><div><span className="metric-icon"><Zap size={16} /></span><span><small>MARCHA</small><strong>{state.gear}<em>ª</em></strong></span></div><div><span className="metric-icon"><Clock3 size={16} /></span><span><small>TIEMPO</small><strong>{formatTime(state.seconds)}</strong></span></div></div></section>
          <section className="panel events-panel" id="eventos"><div className="card-title"><div><span className="section-kicker">ANÁLISIS EN TIEMPO REAL</span><h2>Eventos de conducción</h2></div><span className="count-badge">{state.events.length}</span></div>{state.events.length === 0 ? <div className="empty-events"><div className="shield-icon"><ShieldCheck size={25} /></div><strong>Todo en orden</strong><p>Los eventos de tu conducción aparecerán aquí durante el recorrido.</p></div> : <div className="event-list">{[...state.events].reverse().map((event, index) => <div className="event-row" key={`${event.at}-${index}`}><span className="event-icon"><TriangleAlert size={16} /></span><div><strong>{event.name}</strong><small>Detectado por reglas · {formatTime(event.at)}</small></div></div>)}</div>}<div className="events-footer"><span><span className="tiny-dot" /> Monitoreo por reglas</span><span>EN VIVO</span></div></section></aside>
        </div>
        <div className="lower-grid"><section className="panel controls-panel"><div className="card-title"><div><span className="section-kicker">CONTROLES DE PRUEBA</span><h2>Al volante</h2><p>Usa los botones o tu teclado para controlar el vehículo.</p></div><span className="outline-icon"><Radio size={18} /></span></div><div className="controls-grid">{controls.map(({ command: value, label, keyLabel, icon: Icon }) => <button key={value} className="control" disabled={state.status !== 'running'} onClick={() => command(value)}><span className="control-icon"><Icon size={18} /></span><span>{label}</span><kbd>{keyLabel}</kbd></button>)}</div><div className="controls-note"><span className="tiny-dot" /> También puedes usar los 6 botones de tu ESP32 al conectarlo.</div></section>
        <section className="panel report-panel" id="reporte"><div className="report-heading"><div className="report-symbol"><Sparkles size={19} /></div><span className="ai-pill">ASISTIDO POR IA</span></div><h2>Cada recorrido cuenta.</h2><p>Al finalizar tu sesión, revisa tus eventos y recibe recomendaciones para seguir mejorando.</p>{state.status === 'finished' ? <button className="button report-button" onClick={generateReport} disabled={loadingReport}><Sparkles size={16} /> {loadingReport ? 'Generando análisis...' : reportText ? 'Generar de nuevo' : 'Generar recomendaciones'}</button> : <div className="report-note"><FileText size={16} /> Disponible al finalizar la sesión</div>}</section></div>
        {state.status === 'finished' && <section className="panel full-report" aria-live="polite"><div className="card-title"><div><span className="section-kicker">RESUMEN DE TU RECORRIDO</span><h2>Reporte de sesión</h2></div><button className="button button-outline" onClick={reset}><RotateCcw size={15} /> Nueva sesión</button></div><div className="report-summary"><div><small>RUTA</small><strong>{routes[state.route].name}</strong></div><div><small>DURACIÓN</small><strong>{formatTime(state.seconds)}</strong></div><div><small>EVENTOS REGISTRADOS</small><strong>{state.events.length}</strong></div><div><small>RESULTADO</small><strong>{state.events.length ? 'Hay oportunidades de mejora' : 'Sin infracciones registradas'}</strong></div></div><div className="report-details"><h3>Eventos detectados</h3>{state.events.length ? <ul>{state.events.map((event, index) => <li key={index}>{formatTime(event.at)} · {event.name}</li>)}</ul> : <p>No se detectaron infracciones en las reglas disponibles durante esta sesión.</p>}<h3>Recomendaciones de IA</h3>{reportText ? <p className="ai-response">{reportText}</p> : <p>{reportError || 'Selecciona “Generar recomendaciones” para obtener un análisis de esta sesión.'}</p>}</div><p className="disclaimer">Simulación educativa: las reglas cubren solo el pare, el semáforo y el giro indicado. No sustituye una evaluación de conducción real.</p></section>}
        <footer className="footer"><span>© RUTALAB · SIMULADOR DE CONDUCCIÓN</span><span>Aprender también es avanzar. <span className="footer-heart">✳</span></span></footer>
      </div>
    </main>
    {showConnection && <div className="modal-backdrop" onClick={() => setShowConnection(false)}><section className="modal" role="dialog" aria-modal="true" aria-labelledby="connection-title" onClick={event => event.stopPropagation()}><button className="modal-close" onClick={() => setShowConnection(false)} aria-label="Cerrar"><X size={20} /></button><span className="modal-icon"><Cpu size={22} /></span><div className="section-kicker">CONEXIÓN DEL PROTOTIPO</div><h2 id="connection-title">Conecta tu ESP32</h2><p>Conecta el dispositivo por USB y selecciona su puerto. Web Serial requiere Chrome o Edge y una conexión segura; no está disponible en todos los navegadores.</p><div className="protocol"><strong>Protocolo serial · 115200 baudios</strong><p>Envía un comando por línea desde el ESP32:</p><code>ACELERAR · FRENAR · IZQUIERDA · DERECHA · SUBIR · BAJAR</code><p>También se acepta JSON por línea, por ejemplo: <code>{'{"action":"ACELERAR"}'}</code></p></div>{serialMessage && <p className="serial-message" role="status">{serialMessage}</p>}<div className="modal-actions">{connected ? <button className="button button-outline" onClick={disconnect}><Unplug size={16} /> Desconectar</button> : <button className="button button-primary" onClick={connect}><Cpu size={16} /> Seleccionar puerto</button>}<button className="button button-outline" onClick={() => setShowConnection(false)}><Check size={16} /> Entendido</button></div></section></div>}
  </div>
}
function NavigationIcon() { return <ArrowDownRight size={19} /> }
