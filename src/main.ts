import "./styles/index.css";
import { startApp } from "./app/app";

const root = document.getElementById("app");
if (root === null) {
    throw new Error("index.html has no #app element.");
}
startApp(root).catch((error: unknown) => {
    console.error("Syntext failed to start", error);
    root.textContent = `Syntext failed to start: ${error instanceof Error ? error.message : String(error)}`;
});
