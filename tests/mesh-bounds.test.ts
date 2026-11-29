import { EventEmitter } from "node:events";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Server } from "node:http";

const state = vi.hoisted(() => ({ server: null as null | { emit: (name: string, ...args: unknown[]) => boolean } }));
vi.mock("ws", async () => {
  const { EventEmitter } = await import("node:events");
  return { WebSocket: { OPEN: 1 }, WebSocketServer: class extends EventEmitter {
    constructor() { super(); state.server = this; }
  } };
});
vi.mock("../server/mesh-auth.js", () => ({ verifyMeshToken: (subject: string) => ({ subject }) }));
const { meshHub } = await import("../server/mesh.js");
class Peer extends EventEmitter {
  readyState = 1;
  bufferedAmount = 0;
  sent: string[] = [];
  send(payload: string) { this.sent.push(payload); }
  close() { this.readyState = 3; }
  terminate() { this.readyState = 3; }
  message(data: unknown) { this.emit("message", Buffer.from(JSON.stringify(data))); }
}
let sequence = 0;
let now = Date.now();
function join(): Peer {
  const peer = new Peer();
  state.server!.emit("connection", peer, { socket: { remoteAddress: "local" } });
  peer.message({ type: "hello", token: `bounded-peer-${++sequence}` });
  return peer;
}
beforeAll(() => { meshHub.attach(new EventEmitter() as Server); vi.spyOn(Date, "now").mockImplementation(() => now); });
beforeEach(() => { now += 60_001; });
afterAll(() => { vi.restoreAllMocks(); });
describe("round2 F007: bounded mesh relay work and output", () => {
  it("CR2-04: aggregate exhaustion preserves other peers and heartbeat responses", () => {
    const receiver = join(), senders = Array.from({ length: 12 }, join);
    for (const sender of senders) for (let i = 0; i < 110; i++) sender.message({ type: "report:new", report: { id: `report-${i}` } });
    receiver.sent = [];
    receiver.message({ type: "report:new", report: { id: "over-budget" } });
    expect(receiver.readyState).toBe(1);
    receiver.message({ type: "ping" });
    expect(receiver.sent.map((s) => JSON.parse(s).type)).toContain("pong");
  });
  it("bounds repeated frames from one connection", () => {
    const sender = join(), receiver = join(); receiver.sent = [];
    for (let i = 0; i < 300; i++) sender.message({ type: "report:new", report: { id: `report-${i}` } });
    expect(receiver.sent.length).toBeGreaterThan(0);
    expect(receiver.sent.length).toBeLessThan(300);
    expect(sender.readyState).toBe(3);
  });
  it("bounds total admitted relay frames across connections", () => {
    const receiver = join(), senders = Array.from({ length: 15 }, join); receiver.sent = [];
    for (const sender of senders) for (let i = 0; i < 110; i++) sender.message({ type: "report:new", report: { id: `report-${i}` } });
    expect(receiver.sent.length).toBeLessThan(15 * 110);
  });
  it("disconnects a slow peer instead of growing its output queue", () => {
    const receiver = join(); receiver.sent = []; receiver.bufferedAmount = 1024 * 1024;
    meshHub.broadcast({ type: "report:new", report: { id: "bounded-output" } });
    expect(receiver.sent).toEqual([]);
    expect(receiver.readyState).toBe(3);
  });
});
