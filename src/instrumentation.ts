export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { startMonitorLoop } = await import("./lib/monitor");
    startMonitorLoop();
    const { startSshGitServer } = await import("./lib/ssh-git");
    void startSshGitServer().catch((error) => console.error(error));
  }
}
