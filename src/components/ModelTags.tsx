import type { ReactNode } from 'react';
import type { ModelTag } from '../../shared/modelTags';

/** Small labels, the most important first. Pointing at one says what it means. */
export function Tags({ tags, max = tags.length }: { tags: ModelTag[]; max?: number }) {
  if (!tags.length) return null;
  const hidden = tags.slice(max);
  return (
    <span className="tags">
      {tags.slice(0, max).map((tag) => (
        <span key={tag.id} className="tag" data-kind={tag.kind} title={tag.about}>
          {tag.label}
        </span>
      ))}
      {hidden.length > 0 && (
        <span className="tag" title={hidden.map((tag) => tag.label).join(', ')}>
          +{hidden.length}
        </span>
      )}
    </span>
  );
}

/** Everything known about a model: the facts, then each tag in plain words. Facts without a value are left out. */
export function ModelFacts({ tags, facts }: { tags: ModelTag[]; facts: Array<[string, ReactNode]> }) {
  return (
    <div className="facts">
      <dl>
        {facts.map(
          ([name, value]) =>
            value && (
              <div key={name}>
                <dt>{name}</dt>
                <dd>{value}</dd>
              </div>
            ),
        )}
      </dl>
      {tags.length > 0 && (
        <ul>
          {tags.map((tag) => (
            <li key={tag.id}>
              <span className="tag" data-kind={tag.kind}>
                {tag.label}
              </span>
              {tag.about}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
