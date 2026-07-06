/**
 * lib/video/whep-client.ts
 *
 * Minimal hand rolled WHEP client (WebRTC-HTTP Egress Protocol) for reading
 * a stream from MediaMTX. No dependencies: just RTCPeerConnection and fetch.
 *
 * WHEP in one paragraph: the browser creates a receive-only WebRTC offer and
 * POSTs its SDP to http(s)://mediamtx/{path}/whep. MediaMTX answers with its
 * own SDP (HTTP 201) plus a Location header identifying the session, media
 * starts flowing over WebRTC, and the session is ended with a DELETE to that
 * Location. That is the whole protocol.
 *
 * This module is framework free. React lifecycle, retries and UI state live
 * in components/video/whep-player.tsx.
 */

export interface WhepSession {
  /** Ends the server session and closes the peer connection. Idempotent. */
  close(): void;
}

/**
 * Waits until the peer connection has finished gathering ICE candidates,
 * or until the timeout passes, whichever comes first.
 *
 * Why wait at all: MediaMTX expects the offer to already contain the
 * candidates (trickle ICE from readers is not reliably supported), and
 * sending a complete offer avoids implementing the WHEP PATCH mechanism.
 * With no STUN servers configured, gathering only collects local host
 * candidates and completes in milliseconds, so the timeout is a safety
 * net rather than an expected wait.
 */
function waitForIceGathering(
  pc: RTCPeerConnection,
  timeoutMs = 2000
): Promise<void> {
  if (pc.iceGatheringState === "complete") return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(finish, timeoutMs);
    function finish() {
      clearTimeout(timer);
      pc.removeEventListener("icegatheringstatechange", check);
      resolve();
    }
    function check() {
      if (pc.iceGatheringState === "complete") finish();
    }
    pc.addEventListener("icegatheringstatechange", check);
  });
}

/**
 * Opens one WHEP playback session against MediaMTX.
 *
 * Resolves once the SDP exchange is done (media may still be connecting:
 * watch onConnectionChange for "connected"). Rejects if the exchange fails,
 * for example when the path has no active source yet. The caller is
 * expected to retry on rejection.
 */
export async function startWhepSession(opts: {
  /** Full endpoint, e.g. http://localhost:8889/cirs_cam1/whep */
  url: string;
  /** Fires when the remote video track arrives. Attach to video.srcObject. */
  onTrack: (stream: MediaStream) => void;
  /** Mirrors RTCPeerConnection.connectionState changes. */
  onConnectionChange: (state: RTCPeerConnectionState) => void;
}): Promise<WhepSession> {
  // No iceServers on purpose: the browser talks straight to the MediaMTX
  // host (localhost in dev, the public server in production, both announced
  // through webrtcAdditionalHosts in mediamtx.yml), so local host candidates
  // are enough and no STUN round trip is needed.
  const pc = new RTCPeerConnection();

  let sessionUrl: string | null = null;
  let closed = false;

  const close = () => {
    if (closed) return;
    closed = true;
    if (sessionUrl) {
      // Fire and forget. keepalive lets the DELETE finish even when the
      // user is navigating away from the page.
      fetch(sessionUrl, { method: "DELETE", keepalive: true }).catch(() => {});
    }
    pc.close();
  };

  try {
    // Receive only: the pilot page never sends media. Video only for now,
    // the pool cameras carry no useful audio and the element is muted;
    // adding audio later is one more addTransceiver line.
    pc.addTransceiver("video", { direction: "recvonly" });

    pc.ontrack = (e) => opts.onTrack(e.streams[0]);
    pc.onconnectionstatechange = () =>
      opts.onConnectionChange(pc.connectionState);

    await pc.setLocalDescription(await pc.createOffer());
    await waitForIceGathering(pc);

    const res = await fetch(opts.url, {
      method: "POST",
      headers: { "Content-Type": "application/sdp" },
      body: pc.localDescription!.sdp,
    });

    // MediaMTX answers 201 on success. 404 or 400 usually means the path
    // is unknown or its source is not publishing right now.
    if (!res.ok) {
      throw new Error(`WHEP request failed with HTTP ${res.status}`);
    }

    // The Location header identifies this session for the DELETE teardown.
    // MediaMTX returns it relative, so resolve it against the request URL.
    const location = res.headers.get("Location");
    sessionUrl = location ? new URL(location, opts.url).toString() : null;

    await pc.setRemoteDescription({ type: "answer", sdp: await res.text() });
  } catch (e) {
    close();
    throw e;
  }

  return { close };
}
