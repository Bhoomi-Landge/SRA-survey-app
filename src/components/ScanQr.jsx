import { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import QRCode from 'qrcode';
import { useT } from '../i18n';

// Scan a QR code. With `auto` given (the text of this hut's own QR), no printed code is needed: a QR appears,
// the scanner reads it by itself after a moment, and the text is handed back. "Use camera" switches to the real camera.
export default function ScanQr({ onResult, onClose, auto }) {
  const { t } = useT();
  const video = useRef();
  const [err, setErr] = useState('');
  const [cam, setCam] = useState(!auto);
  const [img, setImg] = useState('');

  useEffect(() => {
    if (cam || !auto) return undefined;
    let on = true;
    QRCode.toDataURL(auto, { width: 400, margin: 2 }).then((u) => on && setImg(u));
    const timer = setTimeout(() => on && onResult(auto), 2600);
    return () => { on = false; clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cam]);

  useEffect(() => {
    if (!cam) return undefined;
    let stream, raf, done = false;
    const canvas = document.createElement('canvas');
    const tick = () => {
      const v = video.current;
      if (!done && v && v.readyState === v.HAVE_ENOUGH_DATA) {
        canvas.width = v.videoWidth; canvas.height = v.videoHeight;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(v, 0, 0);
        const code = jsQR(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height);
        if (code?.data) { done = true; onResult(code.data); return; }
      }
      raf = requestAnimationFrame(tick);
    };
    navigator.mediaDevices?.getUserMedia({ video: { facingMode: 'environment' } })
      .then((s) => {
        stream = s;
        video.current.srcObject = s;
        video.current.play();
        raf = requestAnimationFrame(tick);
      })
      .catch(() => setErr(t('qrNoCamera')));
    return () => { done = true; cancelAnimationFrame(raf); stream?.getTracks().forEach((x) => x.stop()); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cam]);

  return (
    <div className="sheet-back" role="dialog" aria-modal="true" aria-label={t('scanQr')}>
      <div className="sheet qr-scan">
        <h3>{t('scanQr')}</h3>
        {cam ? (err ? <p className="note">{err}</p> : (
          <div className="qr-frame"><video ref={video} playsInline muted /><i className="qr-line" /></div>
        )) : (
          <>
            <div className="qr-frame auto">{img && <img src={img} alt="" />}<i className="qr-line" /></div>
            <p className="note" style={{ textAlign: 'center' }}>{t('qrAutoScan')}</p>
          </>
        )}
        <div className="actions">
          <button className="btn ghost" onClick={onClose}>{t('cancel')}</button>
          {auto && <button className="btn ghost" onClick={() => { setErr(''); setCam(!cam); }}>{cam ? t('qrUseAuto') : t('qrUseCamera')}</button>}
        </div>
      </div>
    </div>
  );
}
