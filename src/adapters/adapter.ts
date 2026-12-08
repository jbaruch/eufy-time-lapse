import type { Readable } from "node:stream";
import type { ConnectSteps } from "./connect-steps.ts";

export type FailureReason =
  | "auth_required"
  | "camera_not_found"
  | "camera_unreachable"
  | "capture_timeout"
  | "stream_lost"
  | "decode_failed"
  | "stale_source"
  | "budget_spent"
  | "cleanup_timeout"
  | "storage_full"
  | "aborted";

export type FailurePhase = "auth" | "discovery" | "connect" | "stream_start" | "first_media" | "decode" | "cleanup" | "position";

export class CaptureFailure extends Error {
  readonly reason: FailureReason;
  readonly phase: FailurePhase;

  constructor(reason: FailureReason, phase: FailurePhase, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "CaptureFailure";
    this.reason = reason;
    this.phase = phase;
  }
}

/** Why an attempt's AbortSignal fired. Passed as the signal's `reason`. */
export type AbortCause = "deadline" | "terminated";

export type AuthInput = { verifyCode: string } | { captcha: { id: string; code: string } };

/** `needs_person` when Eufy asked for a code, which only a person can give. */
export type LoginRenewal = { status: "renewed" } | { status: "needs_person" };

export type AuthState =
  | { status: "authenticated" }
  | { status: "tfa_required" }
  | { status: "captcha_required"; captchaId: string; captchaImage: string };

export type AuthChallenge = Exclude<AuthState, { status: "authenticated" }>;

export interface BatteryReading {
  percent: number | null;
  observedAt: string | null;
  note: string | null;
}

export interface CameraInfo {
  /** Full device serial. Never write it to logs or reports. */
  key: string;
  model: string;
  firmware: string | null;
  energySaving: boolean;
  battery: BatteryReading;
  telemetry: Record<string, string | number | boolean>;
}

export type VideoCodecName = "h264" | "h265" | "unknown";

export type ConnectionPath = "direct" | "relay";

export interface FrameSize {
  width: number;
  height: number;
}

export interface LiveSession {
  codec: VideoCodecName;
  reportedWidth: number | null;
  reportedHeight: number | null;
  reportedFps: number | null;
  video: Readable;
  audio: Readable;
  connectMs: number;
  connectRetries: number;
  /** True when no P2P connection to the camera existed before this attempt. */
  coldConnection: boolean;
  /** Whether video reached us directly or through a relay. The two behave very differently on cellular. */
  connectionPath: ConnectionPath;
  /** Reports each keyframe's coded size, after its bytes have gone to `video`. */
  onKeyframe(listener: (size: FrameSize) => void): void;
}

export interface CleanupResult {
  /** `unknown_after_crash`: the process died before teardown finished, so whether the connection closed can't be known. */
  status: "ok" | "timeout" | "error" | "unknown_after_crash";
  detail: string | null;
}

/**
 * Service-level camera operations. The scheduler, archiver and renderer depend on this contract,
 * never on a concrete SDK.
 */
export interface CameraAdapter {
  readonly name: string;
  readonly version: string;
  authenticate(input?: AuthInput): Promise<AuthState>;
  /** When the stored login ends, if Eufy said. A reason to renew it, not proof that it still works. */
  loginExpiresAt(): Date | null;
  /**
   * Logs in from scratch beside the held login, and swaps the result in only once it's complete. A challenge ends it
   * with the held login untouched. Rejects with CaptureFailure on an outage or a refusal.
   */
  renewLogin(): Promise<LoginRenewal>;
  /** Whether Eufy lists this device as trusted, or null if it can't be asked. Eufy asks an untrusted one for a code at every login. */
  isDeviceTrusted(): Promise<boolean | null>;
  /** Earns this device a place on the trusted list, asking a person for whatever Eufy wants. Answers whether Eufy now lists it. */
  trustDevice(answer: (challenge: AuthChallenge) => Promise<AuthInput>): Promise<boolean>;
  discoverCamera(preferredKey?: string): Promise<CameraInfo>;
  /**
   * Starts a new live session. When this adapter turned tracking on, or can't be sure a reset turned it off, it turns tracking off
   * over that connection before the stream starts. Rejects with CaptureFailure; aborts promptly when `signal` fires.
   */
  openLiveSession(cameraKey: string, signal: AbortSignal): Promise<LiveSession>;
  /**
   * Stops the stream and the camera connection. After a frame that prepareFrame set up, it first turns tracking back on over that
   * same connection. Reports problems in its result.
   */
  /** Resolves with the outcome, including one that failed in a way the adapter understands. A rejection means a bug. */
  teardown(cameraKey: string, timeoutMs: number): Promise<CleanupResult>;
  /** Saves where the camera points now, in the first empty slot, and answers which slot. Rejects with CaptureFailure if the camera didn't keep it. */
  savePosition(cameraKey: string): Promise<number>;
  /**
   * Gets the camera ready for a frame: stops it following what it detects, then turns it to a saved position, or answers "gone",
   * without moving, if that position no longer exists. Tracking stays off until the frame's teardown or resumeTracking turns it
   * back on, and the connection stays open for the frame that follows, so the next openLiveSession or resumeTracking has to come.
   * Rejects with CaptureFailure.
   */
  prepareFrame(cameraKey: string, positionId: number): Promise<"ready" | "gone">;
  /** Lets the camera follow what it detects again, without a connection when the last frame's teardown already did. Rejects with CaptureFailure. */
  resumeTracking(cameraKey: string): Promise<void>;
  /** Deletes a saved position, if it's still there. Rejects with CaptureFailure. */
  forgetPosition(cameraKey: string, positionId: number): Promise<void>;
  /**
   * How far the connect behind the open connection got, including one that's still running or just failed. A frame on a
   * connection prepareFrame opened gets that connect's. Null before any connect, and once a teardown has started.
   */
  connectSteps(): ConnectSteps | null;
  /** Connections to the camera that opened outside an attempt. Each one wakes it. */
  unexpectedConnectionCount(): number;
  shutdown(): Promise<void>;
}
