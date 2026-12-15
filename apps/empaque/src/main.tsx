import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import '@lily/brand/tokens.css'
import './index.css'
import { registrarPwa } from '@lily/pwa/registrar'
import { escucharRecargas } from '@lily/supabase'
import { sb } from './lib/sb'

// El timbre de "actualizar pantallas" del Admin. Aquí SÍ se puede recargar
// sin pensarlo: lo que se marca como hecho ya quedó guardado en la base en
// ese momento, no hay nada a medias que se pueda perder.
// Responde a su nombre (botón de esta pantalla en Admin) y a «cocina»
// (las tres estaciones juntas).
escucharRecargas(sb, ['empaque', 'cocina'], () => window.location.reload())

// Deja la app instalable (icono propio, a pantalla completa) y guarda su
// casco para que abra aunque el internet esté intermitente.
// Se pasa a la versión nueva en cuanto está: el visor no guarda nada en
// la pantalla — lo que se aparta y lo que se cobra viven en la base.
registrarPwa()

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)
