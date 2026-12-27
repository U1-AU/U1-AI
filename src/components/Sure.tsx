import { useEffect, useRef, useState } from 'react';

interface Question {
  title: string;
  about?: string;
  yes: string;
  answer: (yes: boolean) => void;
}
let show: ((question: Question) => void) | undefined;

/** Asks before something that can't simply be undone. `yes` names what happens, such as "Delete". */
export function sure(title: string, yes: string, about?: string): Promise<boolean> {
  return new Promise((answer) => (show ? show({ title, yes, about, answer }) : answer(false)));
}

/** Shows the question of `sure`. It sits once in the window. */
export function SureDialog() {
  const [question, setQuestion] = useState<Question>();
  const dialog = useRef<HTMLDialogElement>(null);
  const last = useRef<Question>(undefined);
  useEffect(() => {
    show = (next) => {
      last.current?.answer(false);
      last.current = next;
      setQuestion(next);
      dialog.current?.showModal();
    };
    return () => {
      show = undefined;
    };
  }, []);
  const close = (yes: boolean) => {
    dialog.current?.close();
    last.current?.answer(yes);
    last.current = undefined;
  };
  return (
    <dialog ref={dialog} className="sure" aria-labelledby="sure-title" onCancel={() => close(false)} onClick={(event) => event.target === dialog.current && close(false)} onKeyDown={(event) => event.stopPropagation()}>
      <form
        method="dialog"
        onSubmit={(event) => {
          event.preventDefault();
          close(true);
        }}
      >
        <h2 id="sure-title">{question?.title}</h2>
        {question?.about && <p>{question.about}</p>}
        <footer>
          <button type="button" className="btn quiet" onClick={() => close(false)}>
            Cancel
          </button>
          <button className="btn primary">{question?.yes}</button>
        </footer>
      </form>
    </dialog>
  );
}
