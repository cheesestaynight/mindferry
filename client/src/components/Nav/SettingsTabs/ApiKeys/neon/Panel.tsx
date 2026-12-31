import type { ReactNode } from 'react';
import { cn } from '~/utils';

type PanelProps = {
  title: string;
  /** Drawn at the end of the heading, such as a count. */
  count?: ReactNode;
  /** Pink edge: something here is live or waiting for the person. */
  live?: boolean;
  className?: string;
  /** Set while a dragged card may be dropped here. */
  dropTarget?: boolean;
  children: ReactNode;
};

export function Panel({ title, count, live = false, className, dropTarget, children }: PanelProps) {
  return (
    <section
      aria-label={title}
      data-drop={dropTarget}
      className={cn('nd-panel', live && 'nd-live', className)}
    >
      <h3 className="nd-head">
        {title}
        {count != null && <b>{count}</b>}
      </h3>
      {children}
    </section>
  );
}

export type Row = { id: string; label: string; value: string };

export function Rows({ rows }: { rows: Row[] }) {
  return (
    <ul className="nd-rows">
      {rows.map((row) => (
        <li key={row.id}>
          <span>{row.label}</span>
          <b>{row.value}</b>
        </li>
      ))}
    </ul>
  );
}
