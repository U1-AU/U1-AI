import { useCallback, useEffect, useRef, useState } from 'react';
import type { AttachmentItem } from '../../shared/types';

const WIDEST = 1600;

/** Shares the screen, or one window, with U1. One picture is taken for each message, and none in between. */
export function useScreen(allowed: boolean, onProblem: (text: string) => void) {
  const [on, setOn] = useState(false);
  const video = useRef<HTMLVideoElement>(undefined);
  const pending = useRef<MediaStream>(undefined);
  const attempt = useRef(0);
  const allowedNow = useRef(allowed);
  allowedNow.current = allowed;
  const stop = useCallback(() => {
    attempt.current += 1;
    pending.current?.getTracks().forEach((track) => track.stop());
    pending.current = undefined;
    for (const track of (video.current?.srcObject as MediaStream | undefined)?.getTracks() ?? []) track.stop();
    video.current = undefined;
    setOn(false);
  }, []);
  useEffect(() => {
    if (!allowed) stop();
  }, [allowed, stop]);
  useEffect(() => stop, [stop]);

  const start = async () => {
    if (!allowedNow.current) return;
    stop();
    const started = attempt.current;
    let stream: MediaStream | undefined;
    const current = () => allowedNow.current && attempt.current === started;
    const release = () => {
      stream?.getTracks().forEach((track) => track.stop());
      if (pending.current === stream) pending.current = undefined;
    };
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 2 }, audio: false });
      if (!current()) return release();
      pending.current = stream;
      const element = document.createElement('video');
      element.muted = true;
      element.srcObject = stream;
      await element.play();
      if (!current()) return release();
      pending.current = undefined;
      video.current = element;
      // macOS and the browser have a Stop button of their own.
      stream.getVideoTracks()[0]?.addEventListener('ended', () => video.current === element && stop());
      setOn(true);
    } catch (error) {
      release();
      if (!current()) return;
      // Closing the picker is not a fault.
      if ((error as Error).name !== 'NotAllowedError' && (error as Error).name !== 'AbortError') onProblem((error as Error).message);
      else onProblem('The screen is not shared. If no choice appeared, allow U1 AI in System Settings, Privacy & Security, Screen Recording.');
    }
  };
  const take = (): AttachmentItem | undefined => {
    const element = video.current;
    if (!allowedNow.current || !element?.videoWidth) return undefined;
    const scale = Math.min(1, WIDEST / element.videoWidth);
    const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(element.videoWidth * scale), height: Math.round(element.videoHeight * scale) });
    canvas.getContext('2d')!.drawImage(element, 0, 0, canvas.width, canvas.height);
    const previewUrl = canvas.toDataURL('image/jpeg', 0.85);
    const data = previewUrl.split(',')[1];
    return { id: crypto.randomUUID(), name: 'Your screen', kind: 'image', mimeType: 'image/jpeg', size: Math.round(data.length * 0.75), data, previewUrl, screen: true };
  };
  return { on, start, stop, take };
}
