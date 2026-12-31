/** When you use U1: answers by weekday and hour, as a small heat grid. */
import { useState, type CSSProperties } from 'react';
import { count, DAYS } from './analyticsData';

export function Hours({ hours }: { hours: number[][] }) {
  const [active, setActive] = useState<[number, number]>();
  const most = Math.max(0, ...hours.flat());
  const day = Math.max(0, hours.findIndex((row) => row.includes(most)));
  const hour = Math.max(0, hours[day]?.indexOf(most) ?? 0);
  const clock = (value: number) => new Date(2026, 0, 1, value).toLocaleTimeString(undefined, { hour: 'numeric' });
  const words = ([row, column]: [number, number]) => {
    const answers = hours[row][column];
    return `${DAYS[row]}, ${clock(column)} – ${clock((column + 1) % 24)}: ${count(answers)} ${answers === 1 ? 'answer' : 'answers'}`;
  };
  return (
    <>
      <div className="hours" role="img" aria-label={`Answers by weekday and hour. The busiest hour is ${words([day, hour])}.`} onPointerLeave={() => setActive(undefined)}>
        {hours.map((row, index) => (
          <div key={DAYS[index]}>
            <span>{DAYS[index].slice(0, 3)}</span>
            {row.map((answers, column) => (
              // Four steps are enough to see a pattern, and few enough to tell apart.
              <i
                key={column}
                data-level={most > 0 && answers ? Math.ceil((answers / most) * 4) : 0}
                style={{ '--c': column + index } as CSSProperties}
                onPointerEnter={() => setActive([index, column])}
              />
            ))}
          </div>
        ))}
        <div className="hours-scale">
          <span />
          {[0, 6, 12, 18].map((value) => (
            <span key={value}>{clock(value)}</span>
          ))}
        </div>
      </div>
      <p className="chart-note">
        <span>{active ? words(active) : `Busiest hour: ${words([day, hour])}`}</span>
        <span className="hours-key" aria-hidden>
          Less
          {[1, 2, 3, 4].map((level) => (
            <i key={level} data-level={level} />
          ))}
          More
        </span>
      </p>
    </>
  );
}
