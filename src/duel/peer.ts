import { packSignal, unpackSignal } from './signal';
import { decodeMessage, encodeMessage, type DuelMessage } from './protocol';

const ICE: RTCConfiguration = {
  iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
};

function waitForIce(pc: RTCPeerConnection): Promise<void> {
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise((resolve) => {
    const timer = window.setTimeout(() => resolve(), 2500);
    pc.addEventListener('icegatheringstatechange', () => {
      if (pc.iceGatheringState === 'complete') {
        window.clearTimeout(timer);
        resolve();
      }
    });
  });
}

export class DuelPeer {
  readonly pc: RTCPeerConnection;
  channel: RTCDataChannel | null = null;
  onMessage: ((message: DuelMessage) => void) | null = null;
  onOpen: (() => void) | null = null;
  onClose: (() => void) | null = null;
  private closed = false;
  private dropTimer = 0;

  constructor() {
    this.pc = new RTCPeerConnection(ICE);
    this.pc.addEventListener('connectionstatechange', () => {
      const state = this.pc.connectionState;
      if (state === 'connected') {
        window.clearTimeout(this.dropTimer);
        this.dropTimer = 0;
        return;
      }
      if (state === 'failed' || state === 'closed') {
        window.clearTimeout(this.dropTimer);
        this.onClose?.();
        return;
      }
      // "disconnected" can be a brief blip. If it stays down, call it lost.
      if (state === 'disconnected' && !this.dropTimer) {
        this.dropTimer = window.setTimeout(() => {
          this.dropTimer = 0;
          if (this.pc.connectionState !== 'connected') this.onClose?.();
        }, 2500);
      }
    });
    this.pc.addEventListener('datachannel', (event) => this.bind(event.channel));
  }

  private bind(channel: RTCDataChannel) {
    this.channel = channel;
    channel.addEventListener('open', () => this.onOpen?.());
    channel.addEventListener('close', () => this.onClose?.());
    channel.addEventListener('message', (event) => {
      const message = decodeMessage(String(event.data));
      if (message) this.onMessage?.(message);
    });
  }

  async createOffer(): Promise<string> {
    this.bind(this.pc.createDataChannel('duel'));
    const offer = await this.pc.createOffer();
    await this.pc.setLocalDescription(offer);
    await waitForIce(this.pc);
    return packSignal(this.pc.localDescription ?? offer);
  }

  async acceptOffer(code: string): Promise<string> {
    const offer = await unpackSignal(code);
    await this.pc.setRemoteDescription(offer);
    const answer = await this.pc.createAnswer();
    await this.pc.setLocalDescription(answer);
    await waitForIce(this.pc);
    return packSignal(this.pc.localDescription ?? answer);
  }

  async acceptAnswer(code: string): Promise<void> {
    const answer = await unpackSignal(code);
    await this.pc.setRemoteDescription(answer);
  }

  send(message: DuelMessage) {
    if (this.channel?.readyState === 'open') this.channel.send(encodeMessage(message));
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    window.clearTimeout(this.dropTimer);
    this.channel?.close();
    this.pc.close();
  }
}
