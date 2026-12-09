import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { blankConnectSteps, describeUnfinishedConnect, noteConnectPacket } from "../src/adapters/connect-steps.ts";
import type { ConnectSteps } from "../src/adapters/connect-steps.ts";
import type { PacketEvent } from "../src/adapters/p2p-policy.ts";

function packet(direction: "in" | "out", type: string, payload: Buffer = Buffer.alloc(0)): PacketEvent {
  return { direction, type, payload, host: "192.0.2.1", port: 32100, did: "ABCDEFG-000123-ABCDE" };
}

/** A camera-address payload naming `ip` the way the SDK reads it: port at byte 2, then the address's bytes in reverse. */
function address(ip: [number, number, number, number]): Buffer {
  const record = Buffer.alloc(16);
  record.writeUInt16LE(40_001, 2);
  record.set([...ip].reverse(), 4);
  return record;
}

const CAMERA = address([198, 51, 100, 7]);

describe("noteConnectPacket", () => {
  it("keeps the first time each step was reached, and counts every lookup", () => {
    const steps = blankConnectSteps();
    noteConnectPacket(steps, packet("out", "f126"), 0);
    noteConnectPacket(steps, packet("in", "f121"), 900);
    noteConnectPacket(steps, packet("out", "f126"), 1000);
    noteConnectPacket(steps, packet("in", "f121"), 1900);
    noteConnectPacket(steps, packet("in", "f140", CAMERA), 38_500);
    noteConnectPacket(steps, packet("in", "f140", CAMERA), 38_600);
    noteConnectPacket(steps, packet("in", "f184"), 40_600);
    assert.deepEqual(steps, { lookups: 2, servers_answered_ms: 900, camera_found_ms: 38_500, relay_ready_ms: 40_600 });
  });

  it("counts only what was sent as a lookup, and only what came back as an answer", () => {
    const steps = blankConnectSteps();
    noteConnectPacket(steps, packet("in", "f126"), 1);
    noteConnectPacket(steps, packet("out", "f121"), 2);
    noteConnectPacket(steps, packet("out", "f140", CAMERA), 3);
    noteConnectPacket(steps, packet("in", "f1d0"), 4);
    assert.deepEqual(steps, blankConnectSteps());
  });

  it("counts the relay-only lookup and its answer, which the SDK uses when it can't tell this host's address", () => {
    const steps = blankConnectSteps();
    noteConnectPacket(steps, packet("out", "f16a"), 0);
    noteConnectPacket(steps, packet("out", "f16a"), 1000);
    noteConnectPacket(steps, packet("in", "f169"), 1400);
    assert.deepEqual(steps, { lookups: 2, servers_answered_ms: 1400, camera_found_ms: null, relay_ready_ms: null });
  });

  it("doesn't take a camera address of 0.0.0.0 as the camera checking in, since the SDK drops it", () => {
    const steps = blankConnectSteps();
    noteConnectPacket(steps, packet("in", "f140", address([0, 0, 0, 0])), 5_000);
    assert.equal(steps.camera_found_ms, null);
    noteConnectPacket(steps, packet("in", "f140", CAMERA), 6_000);
    assert.equal(steps.camera_found_ms, 6_000);
  });
});

describe("describeUnfinishedConnect", () => {
  const steps = (overrides: Partial<ConnectSteps>): ConnectSteps => ({ ...blankConnectSteps(), ...overrides });

  it("says when it never asked", () => {
    assert.equal(describeUnfinishedConnect(steps({})), "It never got as far as asking Eufy's P2P servers where the camera is.");
  });

  it("points at this host's connection when no server answered", () => {
    assert.equal(describeUnfinishedConnect(steps({ lookups: 44 })), "None of Eufy's P2P servers answered its 44 lookups, so check this host's internet connection.");
  });

  it("points at the camera when the servers answered but never had its address", () => {
    assert.equal(
      describeUnfinishedConnect(steps({ lookups: 44, servers_answered_ms: 1012 })),
      "Eufy's P2P servers answered from 1.0 s, but never had the camera's address, which they get only once the camera has woken and checked in.",
    );
  });

  it("points at the relay when the camera checked in but the relay never got ready", () => {
    assert.equal(describeUnfinishedConnect(steps({ lookups: 40, servers_answered_ms: 1012, camera_found_ms: 38_511 })), "The camera checked in at 38.5 s, but the relay never got both ends in.");
  });

  it("goes by the furthest step when a lost packet left an earlier one blank", () => {
    assert.equal(describeUnfinishedConnect(steps({ lookups: 40, camera_found_ms: 38_511 })), "The camera checked in at 38.5 s, but the relay never got both ends in.");
    assert.equal(describeUnfinishedConnect(steps({ lookups: 40, servers_answered_ms: 1012, relay_ready_ms: 40_654 })), "The relay was ready at 40.7 s.");
  });

  it("gives both times when every step was reached", () => {
    assert.equal(
      describeUnfinishedConnect(steps({ lookups: 40, servers_answered_ms: 1012, camera_found_ms: 38_511, relay_ready_ms: 40_654 })),
      "The camera checked in at 38.5 s and the relay was ready at 40.7 s.",
    );
  });
});
