
import { useEffect, useState } from 'react'
import { api } from './services/api'

function App() {
  const [status, setStatus] = useState('Connecting...')

  useEffect(() => {
    api.get('/health')
        .then(response => {
          setStatus(response.data.status)
        })
        .catch(() => {
          setStatus('Connection failed')
        })
  }, [])

  return (
      <main>
        <h1>Movie Streaming Platform</h1>
        <p>Backend status: {status}</p>
      </main>
  )
}

export default App
