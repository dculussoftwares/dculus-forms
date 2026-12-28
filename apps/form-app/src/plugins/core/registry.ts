/** Props of the settings forms automation steps load (components/automations/catalog/steps.ts). */
export interface ConfigFormProps {
  form?: any;
  initialData?: any;
  mode: 'create' | 'edit';
  isSaving: boolean;
  onSave: (data: any) => Promise<void>;
  onCancel: () => void;
  /** Unused by the forms; still passed by ActionSettings. */
  hideEventsSection?: boolean;
  /**
   * True when the caller has already wrapped this form in a disabled context (e.g. a
   * `<fieldset disabled>` for VIEWER permission in the automation builder's NodeConfigPanel).
   * A native `disabled` fieldset does NOT cascade into contentEditable regions like the
   * Lexical rich-text editor, so forms with one must explicitly forward this to its
   * `editable` prop themselves.
   */
  readOnly?: boolean;
  /**
   * Overrides the submit button's default text.
   */
  submitLabelOverride?: string;
  /**
   * Identifies which underlying node/plugin this form instance is configuring — the
   * automation builder's NodeConfigPanel passes `node.id` here. NodeConfigPanel renders the
   * same ConfigForm component type (no `key`) for every action node of a given plugin type,
   * so switching the selected node updates props on the SAME mounted instance rather than
   * remounting it. Forms that latch local state across renders (e.g. to survive an OAuth
   * redirect — see google-sheets/microsoft-sheets ConfigForm) need this to detect "the
   * selected node actually changed" and reset that latch, or a value meant for one node can
   * leak onto whatever different node the user switches to next.
   */
  instanceKey?: string;
  /**
   * Set by the automation builder's NodeConfigPanel when this action node sits downstream of a
   * digest node on a schedule automation (#automations-digest) — the four __digest* scalar
   * pseudo-fields (count/since/until/truncated) are safe to offer as mentions here, and the
   * email ConfigForm also uses this to show its "include response table" toggle. Omitted (or
   * `{ available: false }`) everywhere else — plugin types other than email currently ignore it.
   */
  digestContext?: { available: boolean };
}
