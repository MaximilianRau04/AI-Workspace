import {
  BrowserRouter,
  Routes,
  Route,
  Navigate,
  Outlet,
} from "react-router-dom";
import { AppProvider } from "./context/AppContext";
import ChatPage from "./pages/ChatPage";
import LoginPage from "./pages/LoginPage";
import FoldersPage from "./pages/FoldersPage";
import SharedChatPage from "./pages/SharedChatPage";
import ComparePage from "./pages/ComparePage";

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        {/* Public share links live outside AppProvider, which sends logged-out visitors to /login */}
        <Route path="/s/:token" element={<SharedChatPage />} />
        <Route
          path="*"
          element={
            <AppProvider>
              <AppRoutes />
            </AppProvider>
          }
        />
      </Routes>
    </BrowserRouter>
  );
}

function AppRoutes() {
  return (
    <Routes>
      {/* ChatPage stays mounted when navigating between / and /c/:sessionId */}
      <Route path="/" element={<ChatPage />}>
        <Route index element={<Outlet />} />
        <Route path="c/:sessionId" element={<Outlet />} />
      </Route>
      <Route path="/folders" element={<FoldersPage />} />
      <Route path="/folders/:folderId" element={<FoldersPage />} />
      <Route path="/compare" element={<ComparePage />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
