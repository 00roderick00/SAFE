import { useEffect, useState } from 'react';
import QRCode from 'qrcode';

export const QrCode = ({ value, label }: { value: string; label: string }) => {
  const [src, setSrc] = useState('');
  useEffect(() => {
    let cancelled = false;
    void QRCode.toDataURL(value, { margin: 2, width: 320, errorCorrectionLevel: 'L', color: { dark: '#0E131F', light: '#F4F1EA' } }).then((url) => {
      if (!cancelled) setSrc(url);
    }).catch(() => {
      if (!cancelled) setSrc('');
    });
    return () => { cancelled = true; };
  }, [value]);
  if (!src) return <div className="duel-qr duel-qr--empty" aria-label={label} />;
  return <img className="duel-qr" src={src} alt={label} />;
};
