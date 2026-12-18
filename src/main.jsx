import { lazy, StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'

// eslint-disable-next-line react-refresh/only-export-components -- main.jsx é o ponto de entrada, não um componente
const QuadroPublico = lazy(() => import('./pages/Quadro/QuadroPublico.jsx'))

// Link de compartilhamento de um quadro (?pendencia=<token>): abre direto o
// quadro compartilhado, sem passar pela tela de login — quem recebe o link
// (ex.: o fiscal do contrato) não precisa ter conta no sistema.
const tokenQuadroPublico = new URLSearchParams(window.location.search).get('pendencia')

createRoot(document.getElementById('root')).render(
  <StrictMode>
    {tokenQuadroPublico ? (
      <Suspense fallback={null}>
        <QuadroPublico token={tokenQuadroPublico} />
      </Suspense>
    ) : (
      <App />
    )}
  </StrictMode>,
)
