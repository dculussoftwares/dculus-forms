/** Props of the settings forms that automation steps load (components/automations/catalog/steps.ts). */
export interface ConfigFormProps {
  form?: any;
  initialData?: any;
  mode: 'create' | 'edit';
  isSaving: boolean;
  onSave: (data: any) => Promise<void>;
  onCancel: () => void;
  /**
   * True inside a `<fieldset disabled>`. That does not reach contentEditable regions such as the
   * rich-text editor, so forms with one must turn it off themselves.
   */
  readOnly?: boolean;
  submitLabel: string;
  /** Set when the step comes after a digest, whose totals can then be mentioned. */
  digestContext?: { available: boolean };
}
