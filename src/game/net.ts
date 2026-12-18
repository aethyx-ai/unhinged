export interface RoomPlayer { id: string; name: string; color: number; hat: string; team: number; ready: boolean; isHost: boolean; }
export interface RoomState { code: string; hostId: string; mode: string; arena: string; duration: number; started: boolean; players: RoomPlayer[]; }
export class NetClient {
  ws: WebSocket | null = null;
  myId = '';
  onRoom: ((r: RoomState) => void) | null = null;
  onStarted: ((r: RoomState) => void) | null = null;
  onSnapshot: ((s: any) => void) | null = null;
  onInput: ((from: string, input: any) => void) | null = null;
  onError: ((m: string) => void) | null = null;
  onOpen: (() => void) | null = null;
  onClose: (() => void) | null = null;
  url = 'ws://127.0.0.1:8787';
  private urlOverride: string | null = null;

  constructor() {
    const saved = typeof localStorage !== 'undefined' ? localStorage.getItem('unhinged-server') : null;
    if (saved) this.urlOverride = saved;
  }
  connect(url?: string) {
    const target = url || this.urlOverride || this.url;
    this.disconnect();
    try {
      const ws = new WebSocket(target);
      this.ws = ws;
      ws.onopen = () => this.onOpen?.();
      ws.onclose = () => this.onClose?.();
      ws.onerror = () => this.onError?.(`Could not reach server at ${target}. Is it running? (npm run dev:server)`);
      ws.onmessage = (ev) => {
        let m: any; try { m = JSON.parse(ev.data); } catch { return; }
        if (m.t === 'hello') this.myId = m.id;
        else if (m.t === 'room') this.onRoom?.(m.room);
        else if (m.t === 'started') this.onStarted?.(m.room);
        else if (m.t === 'snapshot') this.onSnapshot?.(m.snap);
        else if (m.t === 'input') this.onInput?.(m.from, m.input);
        else if (m.t === 'error') this.onError?.(m.message);
      };
    } catch (e) { this.onError?.('Invalid server URL'); }
  }
  send(obj: any) { if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(obj)); }
  disconnect() { try { this.ws?.close(); } catch { /* */ } this.ws = null; }
  get connected() { return this.ws?.readyState === 1; }
}
