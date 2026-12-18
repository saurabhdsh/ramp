import { parentPort, workerData } from "node:worker_threads";
import type { RequirementInput } from "./engine.js";
import { createBatchMatcher } from "./workers.js";

if (!parentPort) throw new Error("Matching worker requires a parent port");
const port = parentPort;
const match = createBatchMatcher(workerData);
port.on("message", (batch: RequirementInput[]) => port.postMessage(match(batch)));
