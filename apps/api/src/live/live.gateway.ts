import { Inject, Logger, type OnModuleDestroy } from '@nestjs/common';
import {
  WebSocketGateway,
  WebSocketServer,
  type OnGatewayConnection,
  type OnGatewayInit,
} from '@nestjs/websockets';
import { LIVE_PATH } from '@sitesentry/shared';
import type { Redis } from 'ioredis';
import type { Server, Socket } from 'socket.io';
import { TokensService } from '../auth/tokens.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { REDIS } from '../redis/redis.module.js';
import { LIVE_CHANNEL, type LiveMessage } from './live.service.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const room = (workspaceId: string) => `ws:${workspaceId}`;

/**
 * The live connection. A browser connects with its access token and the workspace it is looking at;
 * the same membership check as every API call decides whether it may listen. It only ever receives
 * "this changed" nudges for that one workspace. The path has no trailing slash because the web
 * proxy removes it, and the path would then not match.
 */
@WebSocketGateway({ path: LIVE_PATH, addTrailingSlash: false, serveClient: false, cors: false })
export class LiveGateway implements OnGatewayInit, OnGatewayConnection, OnModuleDestroy {
  private readonly logger = new Logger(LiveGateway.name);
  private subscriber: Redis | null = null;

  @WebSocketServer() server!: Server;

  constructor(
    private readonly tokens: TokensService,
    private readonly prisma: PrismaService,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  afterInit(): void {
    this.subscriber = this.redis.duplicate();
    this.subscriber.on('message', (_channel: string, raw: string) => {
      try {
        const { workspaceId, event } = JSON.parse(raw) as LiveMessage;
        this.server.to(room(workspaceId)).emit('live', event);
      } catch {
        // Not ours: ignore.
      }
    });
    this.subscriber.subscribe(LIVE_CHANNEL).catch((err: Error) => this.logger.warn(`Live updates are off: ${err.message}`));
  }

  async handleConnection(client: Socket): Promise<void> {
    const { token, workspaceId } = (client.handshake.auth ?? {}) as { token?: unknown; workspaceId?: unknown };
    try {
      if (typeof token !== 'string' || typeof workspaceId !== 'string' || !UUID.test(workspaceId)) throw new Error('bad');
      const claims = await this.tokens.verifyAccess(token);
      const member = await this.prisma.membership.findUnique({
        where: { userId_workspaceId: { userId: claims.userId, workspaceId } },
        select: { role: true },
      });
      if (!member) throw new Error('not a member');
      await client.join(room(workspaceId));
      client.emit('ready');
    } catch {
      client.emit('denied');
      client.disconnect(true);
    }
  }

  async onModuleDestroy(): Promise<void> {
    this.subscriber?.disconnect();
  }
}
