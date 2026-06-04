import { BrowserRouter as Router, Routes, Route } from "react-router-dom";
import Lobby from "@/pages/Lobby";
import ReviewRoom from "@/pages/ReviewRoom";
import Replay from "@/pages/Replay";

export default function App() {
  return (
    <Router>
      <Routes>
        <Route path="/" element={<Lobby />} />
        <Route path="/room/:roomId" element={<ReviewRoom />} />
        <Route path="/room/:roomId/replay" element={<Replay />} />
      </Routes>
    </Router>
  );
}
