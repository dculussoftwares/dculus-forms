import React, { useEffect, useState } from 'react';
import { Button, Checkbox, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@dculus/ui';
import { useTranslation } from '../../../../hooks/useTranslation';

interface Question {
  fieldId: string;
  label: string;
}

interface Props {
  open: boolean;
  questions: Question[];
  onClose: () => void;
  onStart: (fieldIds: string[]) => void;
}

/** Choose which questions to present (all selected by default). */
export const PresenterSetupDialog: React.FC<Props> = ({ open, questions, onClose, onStart }) => {
  const { t } = useTranslation('insights');
  const [selected, setSelected] = useState<string[]>([]);

  useEffect(() => {
    if (open) setSelected(questions.map((q) => q.fieldId));
    // Reset the selection only when the dialog opens
  }, [open]);

  const toggle = (id: string) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const ordered = questions.filter((q) => selected.includes(q.fieldId)).map((q) => q.fieldId);

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{t('present.setupTitle')}</DialogTitle>
          <DialogDescription>{t('present.setupDescription')}</DialogDescription>
        </DialogHeader>
        {questions.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('present.noQuestions')}</p>
        ) : (
          <>
            <div className="flex gap-2">
              <Button size="sm" variant="outline" onClick={() => setSelected(questions.map((q) => q.fieldId))}>{t('present.selectAll')}</Button>
              <Button size="sm" variant="ghost" onClick={() => setSelected([])}>{t('present.clearAll')}</Button>
            </div>
            <ul role="group" aria-label={t('present.questionsLabel')} className="max-h-72 space-y-1 overflow-auto">
              {questions.map((q) => {
                const id = `present-q-${q.fieldId}`;
                return (
                  <li key={q.fieldId} className="flex items-center gap-2 rounded-md px-1 py-1.5 hover:bg-[var(--tf-faint)]">
                    <Checkbox id={id} checked={selected.includes(q.fieldId)} onCheckedChange={() => toggle(q.fieldId)} />
                    <label htmlFor={id} className="flex-1 cursor-pointer text-sm text-foreground">{q.label}</label>
                  </li>
                );
              })}
            </ul>
            {ordered.length === 0 ? <p role="status" className="text-xs text-muted-foreground">{t('present.noneSelected')}</p> : null}
          </>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>{t('present.cancel')}</Button>
          <Button disabled={ordered.length === 0} onClick={() => onStart(ordered)}>{t('present.start')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
