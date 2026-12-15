import { threadId } from 'node:worker_threads';
import { serveWorker } from '../../src/render/pool.ts';

export interface EchoTask {
  i: number;
  delay: number;
  fail?: boolean;
  crash?: boolean;
}

serveWorker<EchoTask, { i: number; thread: number }>(async ({ i, delay, fail, crash }) => {
  await new Promise((r) => setTimeout(r, delay));
  if (crash) process.exit(3);
  if (fail) throw new Error(`task ${i} failed`);
  return { i, thread: threadId };
});
