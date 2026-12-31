import { useEffect, useId, useRef, useState } from 'react';
import { CircleHelp, TriangleAlert } from 'lucide-react';
import { reducedMotion } from '../lib/theme';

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

/** Words in the yes button that mean something is lost, so the sheet warns in ember. */
const LOSES = /\b(delete|remove|discard|erase|forget|clear|reset|uninstall|wipe|revoke|leave|cancel|stop|replace|overwrite)\b/i;

/** Shows the question of `sure`. It sits once in the window. */
export function SureDialog() {
  const [question, setQuestion] = useState<Question>();
  const [leaving, setLeaving] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const last = useRef<Question>(undefined);
  const titleId = useId();
  const aboutId = useId();
  useEffect(() => {
    show = (next) => {
      last.current?.answer(false);
      last.current = next;
      setLeaving(false);
      setQuestion(next);
      if (!dialog.current?.open) dialog.current?.showModal();
    };
    return () => {
      show = undefined;
    };
  }, []);
  const close = (yes: boolean) => {
    const asked = last.current;
    last.current = undefined;
    asked?.answer(yes);
    if (reducedMotion()) return dialog.current?.close();
    setLeaving(true);
    window.setTimeout(() => {
      // A new question may have arrived while this one was leaving.
      if (!last.current) dialog.current?.close();
      setLeaving(false);
    }, 140);
  };
  const losing = Boolean(question && LOSES.test(question.yes));
  const Icon = losing ? TriangleAlert : CircleHelp;
  return (
    <dialog
      ref={dialog}
      className="ov-surface ov-sheet ov-sure"
      data-size="s"
      data-tone={losing ? 'ember' : 'iris'}
      data-leaving={leaving || undefined}
      aria-labelledby={titleId}
      aria-describedby={question?.about ? aboutId : undefined}
      onCancel={(event) => {
        event.preventDefault();
        close(false);
      }}
      onClick={(event) => event.target === dialog.current && close(false)}
      onKeyDown={(event) => event.stopPropagation()}
    >
      <form
        method="dialog"
        className="ov-sheet-body"
        onSubmit={(event) => {
          event.preventDefault();
          close(true);
        }}
      >
        <span className="ov-sure-mark" aria-hidden="true">
          <Icon />
        </span>
        <h2 id={titleId}>{question?.title}</h2>
        {question?.about && <p id={aboutId}>{question.about}</p>}
        <footer className="ov-sheet-foot">
          <button type="button" className="btn quiet" onClick={() => close(false)}>
            Cancel
          </button>
          <button className={losing ? 'btn ov-btn-ember' : 'btn primary'}>
            {question?.yes}
          </button>
        </footer>
      </form>
    </dialog>
  );
}
