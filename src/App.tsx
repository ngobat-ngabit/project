import { IngenuityViewer } from './components/IngenuityViewer'
import './App.css'

function App() {
  return (
    <main className="app">
      <IngenuityViewer />
      <header className="app__header">
        <p className="app__eyebrow">NASA · Mars 2020</p>
        <h1 className="app__title">INGENUITY MARS HELICOPTER</h1>
        <p className="app__subtitle">INTERACTIVE COMPONENT EXPLORER</p>
      </header>
    </main>
  )
}

export default App
