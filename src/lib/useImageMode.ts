import { useCallback, useEffect, useState } from 'react';
import type { ImageMaker, ImageRequest, MadeImage } from '../../shared/types';
import { api } from './api';

const SAVED = 'u1:image';
type Choice = Pick<ImageRequest, 'maker' | 'shape' | 'quality'>;

function savedChoice(): Choice {
  const standard: Choice = { maker: '', shape: 'auto', quality: 'auto' };
  try {
    return { ...standard, ...JSON.parse(localStorage.getItem(SAVED) ?? '{}') };
  } catch {
    return standard;
  }
}

export interface ImageMode {
  on: boolean;
  /** Undefined while U1 is still looking */
  makers?: ImageMaker[];
  choice: Choice;
  /** The picture that the next message changes */
  from?: MadeImage;
  /** What to send, once something can make pictures */
  request?: ImageRequest;
  start: (from?: MadeImage) => void;
  stop: () => void;
  choose: (patch: Partial<Choice>) => void;
  forgetFrom: () => void;
  look: () => void;
}

/** The next message becomes a picture instead of an answer in words. */
export function useImageMode(): ImageMode {
  const [on, setOn] = useState(false);
  const [from, setFrom] = useState<MadeImage>();
  const [makers, setMakers] = useState<ImageMaker[]>();
  const [saved, setSaved] = useState(savedChoice);
  // Never preselect a paid maker merely because no free engine is running.
  const [selectedMaker, setSelectedMaker] = useState('');
  const maker = makers?.some((item) => item.id === selectedMaker) ? selectedMaker : (makers?.find(item => item.id === 'local')?.id ?? '');
  const choice = { ...saved, maker };

  const look = useCallback(() => {
    setMakers(undefined);
    void api.imageMakers().then(setMakers, () => setMakers([]));
  }, []);
  useEffect(() => {
    if (on) look();
  }, [on, look]);

  return {
    on,
    makers,
    choice,
    from,
    request: on && maker ? { ...choice, from: from?.id } : undefined,
    look,
    start: (picture) => {
      setFrom(picture);
      setSelectedMaker('');
      setOn(true);
      window.dispatchEvent(new CustomEvent('u1:focus-composer'));
    },
    stop: () => {
      setOn(false);
      setFrom(undefined);
    },
    choose: (patch) => {
      if (patch.maker !== undefined) setSelectedMaker(patch.maker);
      const next = { ...choice, ...patch };
      setSaved(next);
      localStorage.setItem(SAVED, JSON.stringify(next));
    },
    forgetFrom: () => setFrom(undefined),
  };
}
