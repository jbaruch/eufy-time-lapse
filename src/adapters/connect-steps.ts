import type { PacketEvent } from "./p2p-policy.ts";

/**
 * How far a new connection to the camera got, in milliseconds from the start of its connect. The packets that mark each step
 * are the ones lab/classify.ts reads in more detail.
 */
export interface ConnectSteps {
  /** Lookups sent to Eufy's P2P servers, about one round a second. */
  lookups: number;
  /** When a P2P server first answered at all, which proves this host can reach them. */
  servers_answered_ms: number | null;
  /** When a server first gave the camera's address, not 0.0.0.0. They have one only once the camera has woken and checked in. */
  camera_found_ms: number | null;
  /** When the relay first said both ends were in. */
  relay_ready_ms: number | null;
}

/** f16a is the relay-only lookup, which the SDK sends in place of f126 when it can't tell this host's own address. */
const LOOKUPS: ReadonlySet<string> = new Set(["f120", "f126", "f16a"]);
/** f169 answers f16a with a relay list. */
const SERVER_ANSWERS: ReadonlySet<string> = new Set(["f121", "f169"]);
const CAMERA_ADDRESS = "f140";
const RELAY_READY = "f184";
const NO_ADDRESS = Buffer.alloc(4);

export function blankConnectSteps(): ConnectSteps {
  return { lookups: 0, servers_answered_ms: null, camera_found_ms: null, relay_ready_ms: null };
}

/** Records what `packet`, seen `t` milliseconds into the connect, says about how far it has come. */
export function noteConnectPacket(steps: ConnectSteps, packet: PacketEvent, t: number): void {
  if (packet.direction === "out") {
    if (LOOKUPS.has(packet.type)) steps.lookups += 1;
    return;
  }
  if (SERVER_ANSWERS.has(packet.type)) steps.servers_answered_ms ??= t;
  if (packet.type === CAMERA_ADDRESS && !namesNoAddress(packet.payload)) steps.camera_found_ms ??= t;
  if (packet.type === RELAY_READY) steps.relay_ready_ms ??= t;
}

/** Whether a camera-address packet carries 0.0.0.0, which the SDK drops instead of contacting the camera. */
function namesNoAddress(payload: Buffer): boolean {
  return payload.subarray(4, 8).equals(NO_ADDRESS);
}

/**
 * Where a connect that ran out of time got to, in a sentence that says whose side the trouble is on. Goes by the furthest
 * step reached, since a lost packet can leave an earlier step blank.
 */
export function describeUnfinishedConnect(steps: ConnectSteps): string {
  const at = (ms: number): string => `${(ms / 1000).toFixed(1)} s`;
  if (steps.relay_ready_ms !== null) {
    if (steps.camera_found_ms === null) return `The relay was ready at ${at(steps.relay_ready_ms)}.`;
    return `The camera checked in at ${at(steps.camera_found_ms)} and the relay was ready at ${at(steps.relay_ready_ms)}.`;
  }
  if (steps.camera_found_ms !== null) return `The camera checked in at ${at(steps.camera_found_ms)}, but the relay never got both ends in.`;
  if (steps.servers_answered_ms !== null) {
    return `Eufy's P2P servers answered from ${at(steps.servers_answered_ms)}, but never had the camera's address, which they get only once the camera has woken and checked in.`;
  }
  if (steps.lookups === 0) return "It never got as far as asking Eufy's P2P servers where the camera is.";
  return `None of Eufy's P2P servers answered its ${steps.lookups} lookups, so check this host's internet connection.`;
}
