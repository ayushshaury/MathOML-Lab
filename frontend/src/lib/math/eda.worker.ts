/** Runs one analysis of EDA Studio, away from the page so that it never freezes. */
import { JOBS, type JobName } from "./eda-jobs";

const scope = self as unknown as { onmessage: (e: MessageEvent<{ name: JobName; args: unknown[] }>) => void; postMessage: (m: unknown) => void };
scope.onmessage = ({ data: { name, args } }) => {
  try {
    scope.postMessage({ ok: (JOBS[name] as (...a: unknown[]) => unknown)(...args) });
  } catch (e) {
    scope.postMessage({ error: (e as Error).message });
  }
};
