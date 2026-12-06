import { CATEGORICAL, NEUTRAL } from '../analyticsColors';

/** Per-type icon colours: `color` for the glyph, `bg` is the same colour at low alpha. */
export interface FieldTheme {
  bg: string;
  color: string;
}

const make = (color: string): FieldTheme => ({ color, bg: `${color}1F` });

const [BLUE, AMBER, EMERALD, CORAL, VIOLET, TEAL, PINK] = CATEGORICAL;

export const FIELD_ICON_THEME: Record<string, FieldTheme> = {
  text_input_field: make(EMERALD),
  text_area_field: make(EMERALD),
  phone_number_field: make(TEAL),
  number_field: make(AMBER),
  rating_field: make(AMBER),
  slider_field: make(AMBER),
  image_choice_field: make(VIOLET),
  select_field: make(VIOLET),
  radio_field: make(VIOLET),
  checkbox_field: make(BLUE),
  date_field: make(CORAL),
  time_field: make(CORAL),
  email_field: make(BLUE),
  url_field: make(BLUE),
  file_upload_field: make(EMERALD),
  yes_no_field: make(VIOLET),
  signature_field: make(EMERALD),
  matrix_field: make(VIOLET),
  address_field: make(TEAL),
  ranking_field: make(PINK),
  hidden_field: make(NEUTRAL),
};

export const DEFAULT_ICON_THEME: FieldTheme = make(BLUE);

export const getFieldTheme = (fieldType: string): FieldTheme =>
  FIELD_ICON_THEME[fieldType] ?? DEFAULT_ICON_THEME;
