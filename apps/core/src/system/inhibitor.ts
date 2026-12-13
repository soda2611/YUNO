import { spawn, type ChildProcess } from 'node:child_process';

/**
 * Prevents Linux idle/display sleep while YUNO is actively playing video,
 * without altering persistent OS power settings. No-op on non-Linux systems.
 */
export class SleepInhibitor {
  private child: ChildProcess | null = null;

  public syncPlaybackActive(isPlaying: boolean): void {
    if (process.platform !== 'linux') return;

    if (isPlaying && !this.child) {
      try {
        this.child = spawn(
          'systemd-inhibit',
          [
            '--what=idle:sleep',
            '--who=YUNO',
            '--why=Active video playback on YUNO Screen',
            'sleep',
            'infinity',
          ],
          { stdio: 'ignore' },
        );
        this.child.on('exit', () => {
          this.child = null;
        });
        this.child.on('error', () => {
          this.child = null;
        });
      } catch {
        this.child = null;
      }
    } else if (!isPlaying && this.child) {
      this.release();
    }
  }

  public release(): void {
    if (this.child) {
      try {
        this.child.kill('SIGTERM');
      } catch {
        // ignore
      }
      this.child = null;
    }
  }
}
