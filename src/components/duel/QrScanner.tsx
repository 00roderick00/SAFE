import { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';

export const QrScanner = ({ onCode, onCancel }: { onCode: (code: string) => void; onCancel: () => void }) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let stream: MediaStream | null = null;
    let frame = 0;
    let stopped = false;
    const canvas = document.createElement('canvas');
    const start = async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
        if (!videoRef.current) return;
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
        const tick = () => {
          if (stopped || !videoRef.current) return;
          const video = videoRef.current;
          if (video.videoWidth > 0) {
            canvas.width = video.videoWidth;
            canvas.height = video.videoHeight;
            const ctx = canvas.getContext('2d');
            if (ctx) {
              ctx.drawImage(video, 0, 0);
              const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
              const found = jsQR(image.data, image.width, image.height);
              if (found?.data) {
                onCode(found.data);
                return;
              }
            }
          }
          frame = window.requestAnimationFrame(tick);
        };
        frame = window.requestAnimationFrame(tick);
      } catch {
        setError('Camera permission is needed to scan. You can paste the code instead.');
      }
    };
    void start();
    return () => {
      stopped = true;
      window.cancelAnimationFrame(frame);
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, [onCode]);

  return (
    <div className="duel-scanner">
      <video ref={videoRef} playsInline muted aria-label="Camera preview" />
      {error && <p className="ds-caption">{error}</p>}
      <button className="btn-secondary" onClick={onCancel}>Cancel scan</button>
    </div>
  );
};
