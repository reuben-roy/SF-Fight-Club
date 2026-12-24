import { useEffect, useRef, useState } from "react";

import { Button } from "../styles/components.js";

export function HostCamera() {
  const [cameraOn, setCameraOn] = useState(false);
  const [error, setError] = useState("");
  const video = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    if (!cameraOn) return;
    let active = true;
    let stream: MediaStream | undefined;
    const player = video.current;
    async function start() {
      try {
        if (!navigator.mediaDevices?.getUserMedia || !player) throw new Error("Camera access requires a secure browser connection.");
        const granted = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        if (!active) {
          granted.getTracks().forEach((track) => track.stop());
          return;
        }
        stream = granted;
        player.srcObject = stream;
      } catch (error) {
        if (!active) return;
        setCameraOn(false);
        setError(error instanceof Error ? error.message : "Camera is unavailable.");
      }
    }
    void start();
    return () => {
      active = false;
      stream?.getTracks().forEach((track) => track.stop());
      if (player) player.srcObject = null;
    };
  }, [cameraOn]);

  return (
    <>
      {cameraOn ? <video ref={video} autoPlay muted playsInline className="arena-host__camera" aria-label="Local host camera" /> : null}
      <Button size="sm" variant="ghost" aria-pressed={cameraOn} onClick={() => {
        setError("");
        setCameraOn(!cameraOn);
      }}>{cameraOn ? "Turn camera off" : "Turn camera on"}</Button>
      {error ? <p role="alert">{error}</p> : null}
    </>
  );
}
