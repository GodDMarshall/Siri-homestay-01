'use client';

import { useState } from 'react';
import { Button, Dialog, TagButton } from '@/components/ui';

const FILTERS = ['Exterior', 'Interior', 'Lawn', 'Dusk'] as const;

/** Filter tags that toggle, to show the pressed state and its announcement. */
export function TagFilterDemo() {
  const [active, setActive] = useState<ReadonlySet<string>>(() => new Set(['Exterior']));

  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label="Filter photographs (demo)">
      {FILTERS.map((filter) => (
        <TagButton
          key={filter}
          pressed={active.has(filter)}
          onClick={() => {
            const next = new Set(active);
            if (next.has(filter)) next.delete(filter);
            else next.add(filter);
            setActive(next);
          }}
        >
          {filter}
        </TagButton>
      ))}
    </div>
  );
}

/** A button that shows its loading state for two seconds when pressed. */
export function LoadingButtonDemo() {
  const [loading, setLoading] = useState(false);

  return (
    <Button
      loading={loading}
      loadingLabel="Sending"
      onClick={() => {
        setLoading(true);
        window.setTimeout(() => setLoading(false), 2000);
      }}
    >
      Press to see loading
    </Button>
  );
}

/** A controlled dialog with a footer, to check focus return and Escape. */
export function ControlledDialogDemo() {
  const [open, setOpen] = useState(false);
  const [answer, setAnswer] = useState<string | null>(null);

  return (
    <div className="flex flex-wrap items-center gap-4">
      <Button variant="secondary" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        Open dialog
      </Button>
      <p className="text-sm text-ink-muted" aria-live="polite">
        {answer ? `Last answer: ${answer}` : 'No answer yet.'}
      </p>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title="Release these nights?"
        description="A dialog asks one question and offers a way out."
        footer={
          <>
            <Button
              variant="quiet"
              onClick={() => {
                setAnswer('Kept');
                setOpen(false);
              }}
            >
              Keep them
            </Button>
            <Button
              onClick={() => {
                setAnswer('Released');
                setOpen(false);
              }}
            >
              Release
            </Button>
          </>
        }
      >
        <p>
          Focus moves into the dialog and stays there. Escape, the close button and a click outside
          all close it, and focus returns to the button that opened it.
        </p>
      </Dialog>
    </div>
  );
}
