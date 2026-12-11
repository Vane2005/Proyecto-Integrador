'use client'

import { useEffect, useRef, useState } from 'react'
import mqtt from 'mqtt'
import { parseCommand, type Command } from '@/components/simulator/drive'

const URL = process.env.NEXT_PUBLIC_MQTT_URL
const DEVICE = process.env.NEXT_PUBLIC_MQTT_DEVICE || '+'

/** Recibe los comandos del ESP32 por MQTT (WebSockets). Sin NEXT_PUBLIC_MQTT_URL no hace nada. */
export function useMqttCommands(onCommand: (command: Command) => void) {
  const callbackRef = useRef(onCommand)
  callbackRef.current = onCommand
  const [connected, setConnected] = useState(false)
  const [deviceOnline, setDeviceOnline] = useState(false)

  useEffect(() => {
    if (!URL) return
    const commandTopic = `simulador/${DEVICE}/comando`
    const statusTopic = `simulador/${DEVICE}/estado`
    const client = mqtt.connect(URL, {
      username: process.env.NEXT_PUBLIC_MQTT_USER,
      password: process.env.NEXT_PUBLIC_MQTT_PASS,
      reconnectPeriod: 3000,
      connectTimeout: 10000,
    })
    client.on('connect', () => {
      setConnected(true)
      client.subscribe([commandTopic, statusTopic])
    })
    client.on('close', () => setConnected(false))
    client.on('error', error => console.warn('MQTT:', error.message))
    client.on('message', (topic, payload) => {
      const text = payload.toString()
      if (topic.endsWith('/estado')) return setDeviceOnline(text.trim() === 'online')
      const command = parseCommand(text)
      if (command) callbackRef.current(command)
    })
    return () => { client.end(true) }
  }, [])

  return { enabled: Boolean(URL), connected, deviceOnline }
}
