import { money } from '../../shared/prices';
import { useEffect, useRef, useState } from 'react';
import { Download, ImagePlus, Loader2, Trash2, X } from 'lucide-react';
import { IMAGE_QUALITIES, SHAPES } from '../../shared/images';
import type { ChatMessage, ImageQuality, ImageShape, MadeImage } from '../../shared/types';
import { api, imageUrl } from '../lib/api';
import type { ImageMode } from '../lib/useImageMode';
import { sure } from './Sure';


/** The controls in the message box while the next message becomes a picture. */
export function ImageBar({ mode, onAddKey }: { mode: ImageMode; onAddKey: () => void }) {
  const { makers, choice, from } = mode;
  const online = Boolean(choice.maker && choice.maker!=='local');
  return (
    <div className="image-bar">
      {from ? (
        <span className="image-from">
          <img src={imageUrl(from.id)} alt="" />
          Changing this picture
          <button type="button" aria-label="Make a new picture instead" onClick={mode.forgetFrom}>
            <X />
          </button>
        </span>
      ) : (
        <b>
          <ImagePlus /> Picture
        </b>
      )}
      {!makers ? (
        <small>
          <Loader2 className="animate-spin" /> Looking for something that can make pictures
        </small>
      ) : !makers.length ? (
        <small className="image-setup">
          <span>Use a free local image engine with its HTTP API on port 7860. Draw Things or Stable Diffusion-compatible engines can work without a paid API.</span>
          <button type="button" className="btn" onClick={onAddKey}>
            Optional paid API key
          </button>
          <a className="btn" href="https://drawthings.ai" target="_blank" rel="noreferrer">
            Get Draw Things
          </a>
          <a className="btn" href="https://github.com/leejet/stable-diffusion.cpp" target="_blank" rel="noreferrer">
            Free CPU / GPU engine
          </a>
          <button type="button" className="btn quiet" onClick={mode.look}>
            Look again
          </button>
        </small>
      ) : (
        <>
          <select aria-label="Made with" value={choice.maker} title={makers.find((item) => item.id === choice.maker)?.about} onChange={(event) => mode.choose({ maker: event.target.value })}>
            {!choice.maker && <option value="" disabled>Choose an optional paid maker</option>}
            {makers.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}{item.id !== 'local' ? ' (paid)' : ' (local)'}
              </option>
            ))}
          </select>
          <select aria-label="Shape" value={choice.shape} onChange={(event) => mode.choose({ shape: event.target.value as ImageShape })}>
            {Object.entries(SHAPES).map(([id, shape]) => (
              <option key={id} value={id}>
                {shape.label}
              </option>
            ))}
          </select>
          {online && choice.maker.startsWith('openai:') && (
            <select aria-label="Quality" value={choice.quality} onChange={(event) => mode.choose({ quality: event.target.value as ImageQuality })}>
              {IMAGE_QUALITIES.map(([id, label]) => (
                <option key={id} value={id}>
                  {id === 'auto' ? 'Automatic quality' : label}
                </option>
              ))}
            </select>
          )}
        </>
      )}
      <button type="button" className="image-off" aria-label="Stop making pictures" title="Back to answers in words" onClick={mode.stop}>
        <X />
      </button>
    </div>
  );
}

/** One picture, large, with what can be done with it. */
function Viewer({ picture, onChange, onDelete, onClose }: { picture: MadeImage; onChange: () => void; onDelete?: () => void; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => dialog.current?.showModal(), []);
  return (
    <dialog ref={dialog} className="viewer" aria-label="Picture" onClose={onClose} onClick={(event) => event.target === dialog.current && dialog.current.close()}>
      <img src={imageUrl(picture.id)} alt={picture.prompt} />
      <footer>
        <p className="custom-scroll">{picture.prompt}</p>
        <a className="btn" href={`${imageUrl(picture.id)}?save=1`} download>
          <Download /> Save
        </a>
        <button type="button" className="btn" onClick={onChange}>
          <ImagePlus /> Change
        </button>
        {onDelete && (
          <button type="button" className="btn" onClick={onDelete}>
            <Trash2 /> Delete
          </button>
        )}
        <button type="button" className="btn quiet" onClick={() => dialog.current?.close()}>
          Close
        </button>
      </footer>
    </dialog>
  );
}

/** An answer that is a picture: how far it is, then the result. */
export function MadePicture({ message, onChange }: { message: ChatMessage; onChange: (picture: MadeImage) => void }) {
  const [open, setOpen] = useState(false);
  const [gone, setGone] = useState(false);
  const picture = message.images?.[0];
  if (!picture) {
    if (!message.streaming) return null;
    const { ratio } = SHAPES[message.image?.shape ?? 'auto'];
    return (
      <div className="picture" data-making role="status" style={{ aspectRatio: ratio, maxWidth: 420 * Math.min(1, ratio + 0.15) }}>
        {message.imagePreview && <img src={`data:image/png;base64,${message.imagePreview}`} alt="" />}
        <span>
          {message.imagePreview ? 'Adding detail' : 'Making the picture'}
          {message.image?.maker === 'local' && <small>On this computer it can take a few minutes.</small>}
        </span>
      </div>
    );
  }
  if (gone) return <p className="muted">This picture was deleted.</p>;
  return (
    <figure className="picture">
      <button type="button" aria-label="Open the picture" onClick={() => setOpen(true)}>
        <img src={imageUrl(picture.id)} alt={picture.prompt} onError={() => setGone(true)} />
      </button>
      <figcaption>
        <a className="btn" href={`${imageUrl(picture.id)}?save=1`} download>
          <Download /> Save
        </a>
        <button type="button" className="btn" onClick={() => onChange(picture)}>
          <ImagePlus /> Change
        </button>
        {picture.cost !== undefined && <small title="What OpenAI charges your account for it">{money(picture.cost)}</small>}
      </figcaption>
      {open && (
        <Viewer
          picture={picture}
          onClose={() => setOpen(false)}
          onChange={() => {
            setOpen(false);
            onChange(picture);
          }}
        />
      )}
    </figure>
  );
}

/** Every picture that was made here. */
export function PictureLibrary({ onMake }: { onMake: (from?: MadeImage) => void }) {
  const [pictures, setPictures] = useState<MadeImage[]>();
  const [shown, setShown] = useState<MadeImage>();
  useEffect(() => {
    void api.images().then(setPictures, () => setPictures([]));
  }, []);
  const remove = async (picture: MadeImage) => {
    if (!(await sure('Delete this picture?', 'Delete', 'It also disappears from its chat.'))) return;
    await api.deleteImage(picture.id);
    setPictures((list) => list?.filter((item) => item.id !== picture.id));
    setShown(undefined);
  };
  return (
    <>
      <div className="ext-bar">
        <p className="muted">Pictures you make are kept on this computer.</p>
        <button type="button" className="btn primary" onClick={() => onMake()}>
          <ImagePlus /> Make a picture
        </button>
      </div>
      {pictures?.length === 0 && <p className="picture-none">Nothing here yet. Describe a picture in a chat, and it appears here.</p>}
      <ul className="picture-grid">
        {pictures?.map((picture, index) => (
          <li key={picture.id} style={{ '--i': Math.min(index, 14) } as React.CSSProperties}>
            <button type="button" title={picture.prompt} onClick={() => setShown(picture)}>
              <img loading="lazy" src={imageUrl(picture.id)} alt={picture.prompt} />
            </button>
          </li>
        ))}
      </ul>
      {shown && <Viewer picture={shown} onClose={() => setShown(undefined)} onChange={() => onMake(shown)} onDelete={() => void remove(shown)} />}
    </>
  );
}
