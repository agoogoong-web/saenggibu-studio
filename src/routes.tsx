import type { RouteObject } from "react-router";
import App from "./App";
import Home from "./pages/Home";
import Unit from "./pages/Unit";
import Results from "./pages/Results";
import Traits from "./pages/Traits";
import Setup from "./pages/Setup";

// Every page of the app is listed here, and only here. main.tsx builds the router from this
// array and exposes it as window.__baze.routes so the BAZE preview can list the pages.
// App (src/App.tsx) is the shell around every page (로그인 확인 + 위쪽 메뉴).
export const routes: RouteObject[] = [
  {
    element: <App />,
    children: [
      { index: true, element: <Home /> },
      { path: "/s/:studentId/:area", element: <Unit /> },
      { path: "/results", element: <Results /> },
      { path: "/traits", element: <Traits /> },
      { path: "/setup", element: <Setup /> },
      { path: "*", element: <Home /> },
    ],
  },
];
