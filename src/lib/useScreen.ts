import { useCallback, useEffect, useRef, useState } from 'react';
import type { AttachmentItem } from '../../shared/types';

const WIDEST = 1600;

/** Shares the screen, or one window, with U1. One picture is taken for each message, and none in between. */
export function useScreen(allowed: boolean, onProblem: (text: string) => void) {
  const [on, setOn] = useState(false);
  const video = useRef<HTMLVideoElement>(undefined);
  const stop = useCallback(() => {
    for (const track of (video.current?.srcObject as MediaStream | undefined)?.getTracks() ?? []) track.stop();
    video.current = undefined;
    setOn(false);
  }, []);
  useEffect(() => {
    if (!allowed) stop();
  }, [allowed, stop]);
  useEffect(() => stop, [stop]);

  const start = async () => {
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 2 }, audio: false });
      const element = document.createElement('video');
      element.muted = true;
      element.srcObject = stream;
      await element.play();
      stop();
      video.current = element;
      // macOS and the browser have a Stop button of their own.
      stream.getVideoTracks()[0].addEventListener('ended', () => video.current === element && stop());
      setOn(true);
    } catch (error) {
      // Closing the picker is not a fault.
      if ((error as Error).name !== 'NotAllowedError' && (error as Error).name !== 'AbortError') onProblem((error as Error).message);
      else onProblem('The screen is not shared. If no choice appeared, allow U1 AI in System Settings, Privacy & Security, Screen Recording.');
    }
  };
  const take = (): AttachmentItem | undefined => {
    const element = video.current;
    if (!element?.videoWidth) return undefined;
    const scale = Math.min(1, WIDEST / element.videoWidth);
    const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(element.videoWidth * scale), height: Math.round(element.videoHeight * scale) });
    canvas.getContext('2d')!.drawImage(element, 0, 0, canvas.width, canvas.height);
    const previewUrl = canvas.toDataURL('image/jpeg', 0.85);
    const data = previewUrl.split(',')[1];
    return { id: crypto.randomUUID(), name: 'Your screen', kind: 'image', mimeType: 'image/jpeg', size: Math.round(data.length * 0.75), data, previewUrl, screen: true };
  };
  return { on, start, stop, take };
}
