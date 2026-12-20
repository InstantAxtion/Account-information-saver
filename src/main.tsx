import React from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./styles.css";
import { installHaptics } from "./haptics";
import { applyTheme } from "./settings";
import { isPopup } from "./extension";

applyTheme();
if (isPopup) document.documentElement.classList.add("popup");

installHaptics();

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
