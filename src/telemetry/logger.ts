import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';

/**
 * Local, append-only research log (JSONL). Nothing is sent anywhere.
 * File paths are replaced by short salted hashes so logs can be shared for
 * analysis without revealing project structure; task text and code are never logged.
 */
export class EventLogger {
  private salt: string;

  constructor(private filePath: string, private participantId: string, private enabled: boolean, salt?: string) {
    this.salt = salt ?? crypto.randomBytes(8).toString('hex');
    if (enabled) fs.mkdirSync(path.dirname(filePath), { recursive: true });
  }

  get file(): string {
    return this.filePath;
  }

  log(type: string, data: Record<string, unknown> = {}): void {
    if (!this.enabled) return;
    const event = { t: new Date().toISOString(), participant: this.participantId || null, type, ...data };
    fs.appendFileSync(this.filePath, JSON.stringify(event) + '\n');
  }

  /** Stable pseudonym for a path within one session/salt. */
  hashPath(p: string): string {
    return crypto.createHash('sha256').update(this.salt + p).digest('hex').slice(0, 10);
  }
}
