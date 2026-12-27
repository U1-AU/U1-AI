import { cloudProviderOf } from '../../shared/models';
import { compareScore, noteFor } from '../../shared/modelNotes';

/** What a model is good for, and how it scored on a public test next to models that people know. */
export function WhatItIsLike({ model, name = model }: { model: string; name?: string }) {
  const note = noteFor(model);
  if (!note?.score) {
    return <p className="like">{note ? `${note.about}. ` : ''}No published score was found for this exact model. Compare it with another one on your own question.</p>;
  }
  const { test } = note.score;
  const { words, rows } = compareScore(note.score, name);
  const top = Math.max(...rows.map((row) => row.value));
  return (
    <div className="like">
      {note.about}. {words}.
      <dl>
        {rows.map((row) => (
          <div key={row.name} data-self={row.self}>
            <dt>{row.name}</dt>
            <dd>
              <i style={{ width: `${(row.value / top) * 100}%` }} />
              {row.value}
            </dd>
          </div>
        ))}
      </dl>
      <small>
        Points on the{' '}
        <a className="link" href={test.source} target="_blank" rel="noreferrer">
          {test.name}
        </a>
        , {test.date}.{!cloudProviderOf(model) && ' The smaller file that Ollama downloads may do a little worse.'}
      </small>
    </div>
  );
}
