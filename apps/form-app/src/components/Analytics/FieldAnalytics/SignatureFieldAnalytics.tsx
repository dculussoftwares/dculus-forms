import React, { useMemo } from 'react';
import { SelectionFieldAnalytics } from './SelectionFieldAnalytics';
import { useTranslation } from '../../../hooks/useTranslation';

type SelectionProps = React.ComponentProps<typeof SelectionFieldAnalytics>;

// The server reports a signature in the selection shape under fixed English keys
const SIGNED_KEY = 'Signed';
const NOT_SIGNED_KEY = 'Not signed';

/** Signed vs not signed: the selection charts with the two server keys shown in the viewer's language. */
export const SignatureFieldAnalytics: React.FC<SelectionProps> = (props) => {
  const { t } = useTranslation('selectionFieldAnalytics');
  const { data } = props;

  const translated = useMemo(() => {
    if (!data) return data;
    const label = (option: string) =>
      option === SIGNED_KEY
        ? t('signature.signed')
        : option === NOT_SIGNED_KEY
          ? t('signature.notSigned')
          : option;
    return {
      ...data,
      options: data.options?.map((entry) => ({ ...entry, option: label(entry.option) })),
      topOption: data.topOption ? label(data.topOption) : data.topOption,
    };
  }, [data, t]);

  return <SelectionFieldAnalytics {...props} data={translated} />;
};
