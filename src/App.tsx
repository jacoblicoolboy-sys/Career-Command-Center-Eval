import { Routes, Route } from 'react-router'
import Home from './pages/Home'
import Login from "./pages/Login"
import NotFound from "./pages/NotFound"
import PlatformAuthGate from "./components/PlatformAuthGate"

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<PlatformAuthGate><Home /></PlatformAuthGate>} />
      <Route path="/progress-board" element={<PlatformAuthGate><Home /></PlatformAuthGate>} />
      <Route path="/login" element={<Login />} />
      <Route path="*" element={<PlatformAuthGate><NotFound /></PlatformAuthGate>} />
    </Routes>
  )
}
