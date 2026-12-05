"use client";

import { useEffect, useRef } from "react";
import { createBarcodeDetector, type Detector } from "@/lib/barcode-detector";

// Reads a barcode in `formats` (BarcodeDetector names: "data_matrix",
// "qr_code", "code_128", …) from the rear camera — with the browser's own
// BarcodeDetector where there is one, else the ZXing ponyfill (iOS/iPadOS).
// Calls onResult once with the first code it reads, or the one `pick`
// chooses among the codes in view; unmount to stop.
export function CameraScanner({
  formats,
  onResult,
  onError,
  pick,
}: {
  formats: string[];
  onResult: (text: string) => void;
  onError: (message: string) => void;
  /** The code to return from those in view, given how long codes have been in view; null = keep looking. */
  pick?: (codes: string[], msInView: number) => string | null;
}) {
  const video = useRef<HTMLVideoElement>(null);
  // Latest props without restarting the camera when the parent re-renders.
  const props = useRef({ formats, onResult, onError, pick });
  useEffect(() => {
    props.current = { formats, onResult, onError, pick };
  });

  useEffect(() => {
    let stream: MediaStream | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    let detector: Detector | null = null;
    let firstSeen = 0; // when a code was first in view

    async function tick() {
      if (stopped || !video.current || !detector) return;
      try {
        const codes = (await detector.detect(video.current)).map((c) => c.rawValue).filter(Boolean);
        if (codes.length && !stopped) {
          firstSeen ||= Date.now();
          const { pick } = props.current;
          const text = pick ? pick(codes, Date.now() - firstSeen) : codes[0];
          if (text) return props.current.onResult(text);
        }
      } catch {
        // A frame that isn't ready yet; try the next one.
      }
      timer = setTimeout(tick, 250);
    }

    // Open the camera and load the detector in parallel; the ZXing .wasm is
    // ~1 MB on first use.
    Promise.all([
      navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } }).then((s) => {
        stream = s;
        if (stopped) s.getTracks().forEach((t) => t.stop());
        return s;
      }),
      createBarcodeDetector(props.current.formats),
    ])
      .then(async ([s, d]) => {
        if (stopped || !video.current) return;
        detector = d;
        video.current.srcObject = s;
        await video.current.play();
        tick();
      })
      .catch((err: unknown) => {
        if (stopped) return;
        const denied = err instanceof DOMException && err.name === "NotAllowedError";
        props.current.onError(
          denied ? "Camera access was denied — allow it in the browser's site settings" : "Could not open the camera",
        );
      });

    return () => {
      stopped = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  return <video ref={video} muted playsInline className="aspect-video w-full rounded-md bg-black object-cover" />;
}
