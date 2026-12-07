import type { Metadata, Viewport } from 'next'
import { Geist } from 'next/font/google'
import './globals.css'

const geist = Geist({ subsets: ['latin'], variable: '--font-geist' })
export const metadata: Metadata = { title: 'RutaLab | Simulador de conducción', description: 'Una experiencia interactiva para practicar conducción y analizar cada recorrido.' }
export const viewport: Viewport = { themeColor: '#f4f6f5' }
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="es" className="bg-background"><body className={`${geist.variable} font-sans antialiased`}>{children}</body></html>
}
