import type { BotTestRequest, BotTestResult } from "./botTest.worker";

/** Run the bot test in a worker. */
export function runBotTest(request: BotTestRequest): Promise<BotTestResult> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./botTest.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (e: MessageEvent<BotTestResult>) => {
      worker.terminate();
      if (e.data.error) reject(new Error(e.data.error));
      else resolve(e.data);
    };
    worker.onerror = (e) => {
      worker.terminate();
      reject(new Error(e.message));
    };
    worker.postMessage(request);
  });
}

export type { BotTestResult };
