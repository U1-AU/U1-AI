import { Children, isValidElement, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, Check, Copy } from 'lucide-react';

type Part = ReactElement<{ children?: ReactNode }>;
const partsIn = (node: ReactNode) => Children.toArray(node).filter((item): item is Part => isValidElement(item));

function textOf(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  return isValidElement<{ children?: ReactNode }>(node) ? textOf(node.props.children) : '';
}

/** Reads "$1,250.50", "12 %" and "3.4 GB" as numbers. Other text has none. */
export function numberIn(text: string): number | undefined {
  const match = /^[^\d\p{L}-]*(-?[\d,\s]*\.?\d+)\s*(%|\p{L}{0,3})$/u.exec(text.trim());
  if (!match) return undefined;
  const value = Number(match[1].replace(/[,\s]/g, ''));
  return Number.isFinite(value) ? value : undefined;
}

export function compareCells(a: string, b: string): number {
  const [x, y] = [numberIn(a), numberIn(b)];
  if (x !== undefined && y !== undefined) return x - y;
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}

/** A table in an answer. A press on a heading sorts it, and it can be copied into a spreadsheet. */
export function AnswerTable({ children }: { children?: ReactNode }) {
  const [sort, setSort] = useState<{ column: number; down: boolean }>();
  const [copied, setCopied] = useState(false);
  const table = useRef<HTMLTableElement>(null);
  const [head, body] = partsIn(children);
  const headings = head ? partsIn(partsIn(head.props.children)[0]?.props.children) : [];
  const rows = body ? partsIn(body.props.children) : [];
  const cell = (row: Part) => textOf(partsIn(row.props.children)[sort!.column]?.props.children);
  const sorted = sort ? [...rows].sort((a, b) => compareCells(cell(a), cell(b)) * (sort.down ? -1 : 1)) : rows;
  const press = (column: number) => setSort(sort?.column !== column ? { column, down: false } : sort.down ? undefined : { column, down: true });
  const copy = async () => {
    const lines = [...table.current!.rows].map((row) => [...row.cells].map((item) => item.textContent!.replace(/\s+/g, ' ').trim()).join('\t'));
    await navigator.clipboard.writeText(lines.join('\n'));
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  };
  return (
    <div className="chat-table">
      <div className="custom-scroll" tabIndex={0} role="region" aria-label="Table">
        <table ref={table}>
          <thead>
            <tr>
              {headings.map((item, column) => {
                const here = sort?.column === column;
                return (
                  <th key={column} aria-sort={here ? (sort.down ? 'descending' : 'ascending') : undefined}>
                    {rows.length > 1 ? (
                      <button type="button" title="Sort" onClick={() => press(column)}>
                        {item.props.children}
                        {here && (sort.down ? <ArrowDown /> : <ArrowUp />)}
                      </button>
                    ) : (
                      item.props.children
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>{sorted}</tbody>
        </table>
      </div>
      <button type="button" className="chat-table-copy" aria-label="Copy the table" title="Copy for a spreadsheet" onClick={() => void copy()}>
        {copied ? <Check /> : <Copy />}
      </button>
    </div>
  );
}
