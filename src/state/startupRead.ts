/** A stalled desktop IPC request must show a recoverable startup error, not an endless splash. */
export const STARTUP_READ_TIMEOUT_MS = 35_000;
export async function startupRead<T>(work: Promise<T>, stage: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${stage} did not finish within 35 seconds. Close the app and reopen it; your data has not been reset.`)), STARTUP_READ_TIMEOUT_MS);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
