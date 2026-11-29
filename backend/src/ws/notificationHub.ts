import { IncomingMessage } from 'http';
import type { Server as HttpServer } from 'http';
import type { Duplex } from 'stream';
import jwt from 'jsonwebtoken';
import { WebSocket, WebSocketServer } from 'ws';
import { env } from '../config/env';
import { JwtPayload, NotificationDTO } from '../types/dto';

interface AliveWebSocket extends WebSocket {
  isAlive: boolean;
  userId?: string;
}

const HEARTBEAT_INTERVAL_MS = 30_000;

export class NotificationHub {
  private wss: WebSocketServer;
  private clients = new Map<string, Set<AliveWebSocket>>();
  private heartbeatTimer: NodeJS.Timeout | null = null;
  private attachedServer: HttpServer | null = null;

  constructor() {
    this.wss = new WebSocketServer({ noServer: true });
    this.wss.on('connection', (ws: WebSocket, _req: IncomingMessage) => {
      const socket = ws as AliveWebSocket;
      socket.isAlive = true;

      socket.on('pong', () => {
        socket.isAlive = true;
      });

      socket.on('close', () => {
        this.removeSocket(socket);
      });

      socket.on('error', () => {
        this.removeSocket(socket);
      });
    });

    this.heartbeatTimer = setInterval(() => {
      this.wss.clients.forEach((ws) => {
        const socket = ws as AliveWebSocket;
        if (!socket.isAlive) {
          this.removeSocket(socket);
          socket.terminate();
          return;
        }
        socket.isAlive = false;
        if (socket.readyState === WebSocket.OPEN) {
          socket.ping();
        }
      });
    }, HEARTBEAT_INTERVAL_MS);

    this.heartbeatTimer.unref();
  }

  public attach(server: HttpServer): void {
    if (this.attachedServer === server) {
      return;
    }
    this.attachedServer = server;
    server.on('upgrade', this.handleUpgrade);
  }

  private handleUpgrade = (
    req: IncomingMessage,
    socket: Duplex,
    head: Buffer
  ): void => {
    const extracted = this.parsePathAndToken(req.url || '');
    if (!extracted.matched) {
      socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
      socket.destroy();
      return;
    }

    this.wss.handleUpgrade(req, socket, head, (ws) => {
      const aliveWs = ws as AliveWebSocket;
      const userId = this.verifyToken(extracted.token);
      if (!userId) {
        aliveWs.close(4001, 'Unauthorized');
        return;
      }

      aliveWs.userId = userId;
      this.addSocket(userId, aliveWs);
      this.wss.emit('connection', aliveWs, req);
    });
  };

  public parsePathAndToken(rawUrl: string): {
    matched: boolean;
    token: string | null;
  } {
    try {
      const parsed = new URL(rawUrl, 'http://localhost');
      const pathname = parsed.pathname;

      // Canonical: /ws/notifications/:token (or missing token under /ws/notifications/)
      if (pathname === '/ws/notifications' || pathname === '/ws/notifications/') {
        return { matched: true, token: null };
      }

      if (pathname.startsWith('/ws/notifications/')) {
        const rest = pathname.slice('/ws/notifications/'.length);
        if (rest.includes('/')) {
          return { matched: false, token: null };
        }
        const token = decodeURIComponent(rest).trim();
        return { matched: true, token: token || null };
      }

      // Compatibility alias: /ws?token=<jwt>
      if (pathname === '/ws' || pathname === '/ws/') {
        const token = (parsed.searchParams.get('token') || '').trim();
        return { matched: true, token: token || null };
      }

      return { matched: false, token: null };
    } catch {
      return { matched: false, token: null };
    }
  }

  private verifyToken(token: string | null): string | null {
    if (!token) {
      return null;
    }
    try {
      const decoded = jwt.verify(token, env.jwtSecret) as JwtPayload;
      if (
        decoded &&
        typeof decoded === 'object' &&
        typeof decoded.userId === 'string' &&
        decoded.userId.length > 0
      ) {
        return decoded.userId;
      }
      return null;
    } catch {
      return null;
    }
  }

  private addSocket(userId: string, ws: AliveWebSocket): void {
    let userSockets = this.clients.get(userId);
    if (!userSockets) {
      userSockets = new Set<AliveWebSocket>();
      this.clients.set(userId, userSockets);
    }
    userSockets.add(ws);
  }

  private removeSocket(ws: AliveWebSocket): void {
    if (!ws.userId) {
      return;
    }
    const userSockets = this.clients.get(ws.userId);
    if (!userSockets) {
      return;
    }
    userSockets.delete(ws);
    if (userSockets.size === 0) {
      this.clients.delete(ws.userId);
    }
  }

  public sendNotification(userId: string, notification: NotificationDTO): void {
    const userSockets = this.clients.get(userId);
    if (!userSockets || userSockets.size === 0) {
      return;
    }

    const payload = JSON.stringify({
      event: 'notification',
      data: notification,
    });

    for (const ws of userSockets) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(payload);
      }
    }
  }

  public getConnectedCount(userId?: string): number {
    if (userId) {
      return this.clients.get(userId)?.size ?? 0;
    }
    let total = 0;
    for (const set of this.clients.values()) {
      total += set.size;
    }
    return total;
  }

  public async close(): Promise<void> {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.attachedServer) {
      this.attachedServer.off('upgrade', this.handleUpgrade);
      this.attachedServer = null;
    }
    for (const ws of this.wss.clients) {
      ws.terminate();
    }
    this.clients.clear();
    await new Promise<void>((resolve) => {
      this.wss.close(() => resolve());
    });
  }
}

export const notificationHub = new NotificationHub();
