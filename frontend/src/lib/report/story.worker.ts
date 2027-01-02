/** Writes the story of the report away from the page, so that the page never freezes. */
import { JOBS, type JobName } from "../math/eda-jobs";
import { storyOf, type Run, type StoryInput } from "./story";

const scope = self as unknown as { onmessage: (e: MessageEvent<StoryInput>) => void; postMessage: (m: unknown) => void };
const run = (async (name: JobName, args: unknown[]) => (JOBS[name] as (...a: unknown[]) => unknown)(...args)) as Run;

scope.onmessage = async ({ data }) => {
  try {
    scope.postMessage({ ok: await storyOf(data, run, (stage) => scope.postMessage({ stage })) });
  } catch (e) {
    scope.postMessage({ error: (e as Error).message });
  }
};
