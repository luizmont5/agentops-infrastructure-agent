import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import "@fontsource/ibm-plex-sans/400.css";
import "@fontsource/ibm-plex-sans/500.css";
import "@fontsource/ibm-plex-sans/600.css";
import "@fontsource/ibm-plex-mono/400.css";

import { App } from "./App.js";
import "./styles/global.css";

const root = document.getElementById("root");
if (root === null) {
  throw new Error("Elemento raiz ausente.");
}

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
