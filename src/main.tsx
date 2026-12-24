import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { COHESION } from "@/components/liquid-glass/engine";
import { App } from "./App";
import { startNative } from "./native";
import { receivePwaShare } from "./share/incoming";
import "./styles/app.css";

// Các nút ở đây luôn tách rời. Để kit hòa chúng vào nhau thì nút trong tấm trượt bị khuyết theo nút nằm khuất bên dưới.
COHESION.on = false;

startNative();
void receivePwaShare();
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
