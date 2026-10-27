import { IngenuityViewer } from './components/IngenuityViewer'
import './App.css'

function App() {
  return (
    <main className="app">
      <IngenuityViewer />
      <header className="app__header">
        <p className="app__eyebrow">NASA · Mars 2020</p>
        <h1 className="app__title">Ingenuity Mars Helicopter</h1>
        <p className="app__subtitle">
          Drag to orbit · Scroll or pinch to zoom · Select a marker for details
        </p>
      </header>
    </main>
  )
}

export default App
