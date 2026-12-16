import type { Room } from './room';
import type { Club } from './club';

export interface Env {
  ROOMS: DurableObjectNamespace<Room>;
  CLUB: DurableObjectNamespace<Club>;
  ASSETS: Fetcher;
  /** Local testing only: speeds up the clock (e.g. 0.1 = 10x faster). */
  TIME_SCALE?: string;
  /** Secret used for password resets: `npx wrangler secret put ADMIN_KEY` */
  ADMIN_KEY?: string;
}
