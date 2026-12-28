import { useMemo } from 'react';
import { FillableFormField, type FormSchema } from '@dculus/types';

/** Every question a response can answer, in form order, without deleted ones. */
export const useFillableFields = (formSchema: FormSchema | null): FillableFormField[] =>
  useMemo(
    () =>
      (formSchema?.pages ?? []).flatMap((page) =>
        page.fields.filter((field): field is FillableFormField => field instanceof FillableFormField && !field.deleted)
      ),
    [formSchema]
  );
